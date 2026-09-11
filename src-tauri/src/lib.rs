pub mod command_exec;
pub mod commands;
pub mod db;
pub mod file_browser;
pub mod gh;
pub mod git;
pub mod ignore;
pub mod logging;
pub mod models;
pub mod startup;
pub mod svn;
pub mod utils;
pub mod windows;

pub fn run() {
    if !crate::windows::ensure_single_instance() {
        return;
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            logging::init(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::add_ignore_rule,
            commands::add_repository,
            commands::cancel_operation,
            commands::check_gh_status,
            commands::check_remote_updates,
            commands::clear_operation_logs,
            commands::clone_repository,
            commands::commit_repository,
            commands::consume_startup_context,
            commands::delete_repository,
            commands::detect_repository,
            commands::ensure_directory,
            commands::get_windows_context_menu_status,
            commands::get_gh_repo_info,
            commands::get_ignore_rules,
            commands::get_repository_diff,
            commands::get_repository_status,
            commands::gh_list_actions,
            commands::gh_create_pr,
            commands::gh_list_directory,
            commands::gh_list_prs,
            commands::gh_open_browser,
            commands::gh_read_file,
            commands::git_fetch,
            commands::git_log,
            commands::git_show_detail,
            commands::git_reset,
            commands::git_stash_drop,
            commands::git_stash_list,
            commands::git_stash_pop,
            commands::git_stash_push,
            commands::install_windows_context_menu,
            commands::list_branches,
            commands::list_operation_logs,
            commands::delete_quality_script,
            commands::get_commit_hooks,
            commands::get_quality_scripts,
            commands::open_in_explorer,
            commands::list_repositories,
            commands::list_repository_files,
            commands::log_operation,
            commands::open_svn_cli_download_page,
            commands::parse_remote_owner_repo,
            commands::pick_folder,
            commands::read_repository_file,
            commands::refresh_repository,
            commands::remove_ignore_rule,
            commands::retry_push,
            commands::run_quality_script,
            commands::run_all_quality_scripts,
            commands::save_commit_hooks,
            commands::save_quality_script,
            commands::stage_all_files,
            commands::test_hook_script,
            commands::svn_remote_cat,
            commands::svn_remote_list,
            commands::svn_cleanup,
            commands::svn_log_command,
            commands::svn_show_detail,
            commands::svn_resolve,
            commands::svn_resolve_accept,
            commands::svn_update_force,
            commands::svn_update_force_streaming_cmd,
            commands::svn_revert,
            commands::switch_branch,
            commands::uninstall_windows_context_menu,
            commands::unstage_all_files,
            commands::unstage_file,
            commands::update_gitignore,
            commands::update_repository,
            commands::update_repository_info,
            commands::update_repository_tags,
            commands::update_svn_ignore,
        ])
        .run(tauri::generate_context!())
        .expect("error while running GVMT");
}
