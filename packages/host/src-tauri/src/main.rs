// Windows 的 release 构建不额外弹控制台窗口；debug 构建保留，方便看日志。
#![cfg_attr(
    all(not(debug_assertions), target_os = "windows"),
    windows_subsystem = "windows"
)]

fn main() {
    skein_host_lib::run()
}
