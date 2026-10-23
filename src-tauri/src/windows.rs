/// Uses a Windows named mutex. Returns `true` if this is the first instance,
/// `false` if another instance is already running.
pub fn ensure_single_instance() -> bool {
    #[cfg(windows)]
    {
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Foundation::{CloseHandle, FALSE};
        use windows_sys::Win32::System::Threading::CreateMutexW;

        let mutex_name: Vec<u16> = OsStr::new("Local\\GVMT_SingleInstance")
            .encode_wide()
            .chain(Some(0))
            .collect();

        let handle = unsafe { CreateMutexW(std::ptr::null_mut(), FALSE, mutex_name.as_ptr()) };
        if handle.is_null() {
            return true;
        }

        let err = unsafe { windows_sys::Win32::Foundation::GetLastError() };
        if err == windows_sys::Win32::Foundation::ERROR_ALREADY_EXISTS as u32 {
            unsafe { CloseHandle(handle) };
            // Try to bring the existing window to foreground
            unsafe {
                use windows_sys::Win32::UI::WindowsAndMessaging::{
                    SetForegroundWindow, ShowWindow, SW_RESTORE,
                };
                let hwnd = windows_sys::Win32::UI::WindowsAndMessaging::FindWindowW(
                    std::ptr::null(),
                    std::ptr::null(),
                );
                if !hwnd.is_null() {
                    ShowWindow(hwnd, SW_RESTORE);
                    SetForegroundWindow(hwnd);
                }
            }
            return false;
        }

        // Keep the mutex handle open for the process lifetime.
        let _ = handle;
        true
    }

    #[cfg(not(windows))]
    {
        true
    }
}

#[cfg(windows)]
fn parse_colorref(value: &str) -> Option<u32> {
    let hex = value.trim().trim_start_matches('#');
    if hex.len() != 6 {
        return None;
    }
    let rgb = u32::from_str_radix(hex, 16).ok()?;
    Some(((rgb & 0x0000ff) << 16) | (rgb & 0x00ff00) | ((rgb & 0xff0000) >> 16))
}

#[cfg(windows)]
pub fn set_window_titlebar_theme(
    hwnd: isize,
    dark: bool,
    caption_color: Option<&str>,
    text_color: Option<&str>,
    border_color: Option<&str>,
) -> Result<(), String> {
    use windows_sys::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_CAPTION_COLOR, DWMWA_TEXT_COLOR,
        DWMWA_USE_IMMERSIVE_DARK_MODE,
    };

    let hwnd = hwnd as *mut core::ffi::c_void;
    let dark_value: i32 = if dark { 1 } else { 0 };

    unsafe {
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_USE_IMMERSIVE_DARK_MODE as u32,
            &dark_value as *const _ as *const core::ffi::c_void,
            std::mem::size_of::<i32>() as u32,
        );

        if let Some(color) = caption_color.and_then(parse_colorref) {
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_CAPTION_COLOR as u32,
                &color as *const _ as *const core::ffi::c_void,
                std::mem::size_of::<u32>() as u32,
            );
        }
        if let Some(color) = text_color.and_then(parse_colorref) {
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_TEXT_COLOR as u32,
                &color as *const _ as *const core::ffi::c_void,
                std::mem::size_of::<u32>() as u32,
            );
        }
        if let Some(color) = border_color.and_then(parse_colorref) {
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_BORDER_COLOR as u32,
                &color as *const _ as *const core::ffi::c_void,
                std::mem::size_of::<u32>() as u32,
            );
        }
    }

    Ok(())
}

#[cfg(not(windows))]
pub fn set_window_titlebar_theme(
    _hwnd: isize,
    _dark: bool,
    _caption_color: Option<&str>,
    _text_color: Option<&str>,
    _border_color: Option<&str>,
) -> Result<(), String> {
    Ok(())
}
