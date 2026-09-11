use std::path::Path;

use quick_xml::events::{BytesStart, Event};
use quick_xml::Reader;

use super::cli;
use super::error::SvnError;

/// `svn status --xml` 的一条变更项，路径已转成相对仓库根目录。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StatusEntry {
    pub path: String,
    /// svn 的 `item` 属性原值，例如 `modified` / `unversioned`
    pub item: String,
    pub is_dir: bool,
}

/// 拉取并解析工作副本状态。
///
/// 用 `--xml` 而非人类可读输出：XML 的元素与属性名是协议级常量，
/// 与系统 locale 无关；旧实现按固定 8 列切字符串，还要从进程 CWD
/// 反推相对路径（对已删除/缺失的文件 canonicalize 会失败）。
/// `--ignore-externals` 避免为外部目录付出整棵子树的扫描代价。
pub fn fetch_status_entries(root_path: &str) -> Result<Vec<StatusEntry>, SvnError> {
    let args = vec![
        "status".to_string(),
        "--xml".to_string(),
        "--ignore-externals".to_string(),
        root_path.to_string(),
    ];
    let output = cli::run_svn(&args, cli::TIMEOUT_READ)?.into_result()?;
    Ok(relativize_entries(parse_status_xml(&output.stdout)?, root_path))
}

/// 把 XML 回显的绝对路径转成相对仓库根目录的路径，并顺带丢弃根目录之外的条目。
///
/// 前端的变更树、提交与 diff 全部按相对路径工作，这一步漏掉会让整份变更列表
/// 带上绝对路径前缀。`is_dir` 只对 unversioned 条目做一次 stat ——
/// 版本控制内的条目绝大多数是文件，为它们逐个 stat 是纯粹的磁盘开销；
/// `is_dir` 仅用于 `ChangeBadge` 的图标，不参与树结构。
fn relativize_entries(entries: Vec<StatusEntry>, root_path: &str) -> Vec<StatusEntry> {
    entries
        .into_iter()
        .filter_map(|mut entry| {
            let relative = to_relative_path(&entry.path, root_path)?;
            entry.is_dir = entry.item == "unversioned" && is_directory(root_path, &relative);
            entry.path = relative;
            Some(entry)
        })
        .collect()
}

/// 把 svn 的 `item` 属性映射到前端的 `ChangeStatus`。
///
/// 比旧的单字符状态码可靠：XML 给的是完整单词，不存在列宽与位置歧义。
pub fn status_kind(item: &str) -> &'static str {
    match item {
        "added" => "added",
        "modified" | "merged" => "modified",
        "deleted" => "deleted",
        "replaced" => "renamed",
        "unversioned" => "untracked",
        "missing" => "missing",
        "conflicted" | "obstructed" => "conflicted",
        // ignored / external / incomplete / normal / none 不出现在变更列表里
        _ => "unknown",
    }
}

fn parse_status_xml(xml: &str) -> Result<Vec<StatusEntry>, SvnError> {
    let mut reader = Reader::from_str(xml);
    reader.config_mut().trim_text(true);

    let mut entries = Vec::new();
    let mut path: Option<String> = None;
    let mut item: Option<String> = None;
    let mut tree_conflicted = false;

    loop {
        match reader.read_event() {
            Ok(Event::Start(event)) => match event.local_name().as_ref() {
                b"entry" => {
                    path = attribute(&event, b"path")?;
                    item = None;
                    tree_conflicted = false;
                }
                b"wc-status" => {
                    item = attribute(&event, b"item")?;
                    tree_conflicted =
                        attribute(&event, b"tree-conflicted")?.is_some_and(|value| value == "true");
                }
                _ => {}
            },
            // 自闭合写法也要认：<wc-status .../>
            Ok(Event::Empty(event)) => {
                if event.local_name().as_ref() == b"wc-status" {
                    item = attribute(&event, b"item")?;
                    tree_conflicted =
                        attribute(&event, b"tree-conflicted")?.is_some_and(|value| value == "true");
                }
            }
            Ok(Event::End(event)) => {
                if event.local_name().as_ref() == b"entry" {
                    if let (Some(entry_path), Some(mut entry_item)) = (path.take(), item.take()) {
                        // 树冲突在 XML 里是独立标记，统一归到 conflicted，
                        // 否则会被 wc-status 的 item 值盖掉
                        if tree_conflicted {
                            entry_item = "conflicted".to_string();
                        }
                        entries.push(StatusEntry {
                            path: entry_path,
                            item: entry_item,
                            is_dir: false,
                        });
                    }
                }
            }
            Ok(Event::Eof) => break,
            Err(error) => {
                return Err(SvnError::other(format!("解析 svn status --xml 失败: {error}")))
            }
            _ => {}
        }
    }

    Ok(entries)
}

/// 取属性值并做 XML 实体反转义。
///
/// 旧的手写 XML 扫描不做反转义，文件名或提交信息里的 `&amp;` / `&lt;`
/// 会原样进入界面。
fn attribute(event: &BytesStart<'_>, name: &[u8]) -> Result<Option<String>, SvnError> {
    for attribute in event.attributes() {
        let attribute =
            attribute.map_err(|error| SvnError::other(format!("解析 XML 属性失败: {error}")))?;
        if attribute.key.as_ref() == name {
            let value = attribute
                .unescape_value()
                .map_err(|error| SvnError::other(format!("解析 XML 属性值失败: {error}")))?;
            return Ok(Some(value.into_owned()));
        }
    }
    Ok(None)
}

/// 把 `--xml` 给出的绝对路径转成相对仓库根目录的路径。
///
/// Windows 上 svn 回显的是命令里传入的写法（反斜杠），且大小写不敏感，
/// 因此两侧都做分隔符统一与（Windows 下）小写比较。
fn to_relative_path(entry_path: &str, root_path: &str) -> Option<String> {
    let entry = entry_path.replace('\\', "/");
    let root = root_path.replace('\\', "/");
    let root = root.trim_end_matches('/');

    let remainder = if cfg!(windows) {
        strip_prefix_ascii_case_insensitive(&entry, root)?
    } else {
        entry.strip_prefix(root)?
    };

    let relative = remainder.trim_start_matches('/');
    if relative.is_empty() {
        return None;
    }
    Some(relative.to_string())
}

/// 大小写不敏感地剥掉前缀，返回剩余部分在原串上的切片。
///
/// 刻意不用「`to_lowercase()` 之后按长度切片」：Unicode 小写化可能改变字节长度
/// （例如 `İ` → `i̇`），那样算出的下标会落在字符中间，`&str` 切片直接 panic。
/// 逐字符比较则始终以原串的字符边界为准。
fn strip_prefix_ascii_case_insensitive<'a>(value: &'a str, prefix: &str) -> Option<&'a str> {
    let mut remainder = value.char_indices();
    for prefix_character in prefix.chars() {
        let (_, value_character) = remainder.next()?;
        if !value_character.eq_ignore_ascii_case(&prefix_character) {
            return None;
        }
    }
    let start = remainder
        .next()
        .map(|(index, _)| index)
        .unwrap_or(value.len());
    Some(&value[start..])
}

fn is_directory(root_path: &str, relative_path: &str) -> bool {
    Path::new(root_path)
        .join(relative_path.replace('/', std::path::MAIN_SEPARATOR_STR))
        .is_dir()
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<status>
<target path="D:\repo">
<entry path="D:\repo\src\a.txt">
<wc-status props="none" item="modified" revision="5"></wc-status>
</entry>
<entry path="D:\repo\中文 目录\b.txt">
<wc-status props="none" item="added" revision="-1"></wc-status>
</entry>
<entry path="D:\repo\新建文件夹">
<wc-status props="none" item="unversioned"></wc-status>
</entry>
<entry path="D:\repo\conflicted.txt">
<wc-status props="none" item="modified" tree-conflicted="true"></wc-status>
</entry>
</target>
</status>"#;

    #[test]
    fn parses_all_entries() {
        let entries = parse_status_xml(SAMPLE).expect("应当解析成功");
        assert_eq!(entries.len(), 4);
        assert_eq!(entries[0].item, "modified");
        assert_eq!(entries[1].item, "added");
        assert_eq!(entries[2].item, "unversioned");
    }

    #[test]
    fn tree_conflict_wins_over_item_value() {
        let entries = parse_status_xml(SAMPLE).unwrap();
        assert_eq!(entries[3].item, "conflicted");
    }

    #[test]
    fn keeps_non_ascii_paths_intact() {
        let entries = parse_status_xml(SAMPLE).unwrap();
        assert!(entries[1].path.contains("中文 目录"));
    }

    #[test]
    fn unescapes_xml_entities() {
        let xml = r#"<status><target path="/r"><entry path="/r/a&amp;b&gt;c.txt"><wc-status item="modified"/></entry></target></status>"#;
        let entries = parse_status_xml(xml).unwrap();
        assert_eq!(entries[0].path, "/r/a&b>c.txt");
    }

    #[test]
    fn maps_svn_items_to_change_status() {
        assert_eq!(status_kind("modified"), "modified");
        assert_eq!(status_kind("merged"), "modified");
        assert_eq!(status_kind("unversioned"), "untracked");
        assert_eq!(status_kind("missing"), "missing");
        assert_eq!(status_kind("obstructed"), "conflicted");
        assert_eq!(status_kind("normal"), "unknown");
        assert_eq!(status_kind("ignored"), "unknown");
    }

    #[test]
    fn relativizes_parsed_entries_and_drops_outside_paths() {
        let xml = r#"<status><target path="D:\repo">
<entry path="D:\repo\src\a.txt"><wc-status item="modified"/></entry>
<entry path="D:\repo\中文\b.txt"><wc-status item="added"/></entry>
<entry path="D:\other\c.txt"><wc-status item="modified"/></entry>
</target></status>"#;
        let entries = relativize_entries(parse_status_xml(xml).unwrap(), "D:\\repo");
        assert_eq!(entries.len(), 2, "根目录之外的条目必须被丢弃");
        assert_eq!(entries[0].path, "src/a.txt");
        assert_eq!(entries[1].path, "中文/b.txt");
    }

    #[test]
    fn strips_root_prefix() {
        assert_eq!(
            to_relative_path("D:\\repo\\src\\a.txt", "D:\\repo").as_deref(),
            Some("src/a.txt")
        );
        // Windows 大小写不敏感
        if cfg!(windows) {
            assert_eq!(
                to_relative_path("D:\\Repo\\src\\a.txt", "d:\\repo").as_deref(),
                Some("src/a.txt")
            );
        }
        // 根目录自身不是变更项
        assert_eq!(to_relative_path("D:\\repo", "D:\\repo"), None);
        // 根前缀之外的路径应当被丢弃
        assert_eq!(to_relative_path("D:\\other\\a.txt", "D:\\repo"), None);
    }
}
