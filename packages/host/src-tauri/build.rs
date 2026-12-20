fn main() {
    // Android 15+ 的 16KB 页设备要求 .so 的 ELF 段按 16KB 对齐，4KB 对齐的库
    // 在这些设备上会直接加载失败；对 4KB 页设备没有副作用。
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("android") {
        println!("cargo:rustc-link-arg=-Wl,-z,max-page-size=16384");
    }
    tauri_build::build()
}
