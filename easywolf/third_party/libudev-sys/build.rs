// TuxTavern: links the library itself, not libudev.pc's libudev.so. On Alpine only eudev-dev has that,
// and it cannot be installed beside libudev-zero.
fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rustc-link-lib=dylib:+verbatim=libudev.so.1");
}
