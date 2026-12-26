import AppKit
for f in NSFontManager.shared.availableFontFamilies where f.contains("Song") || f.contains("宋") || f.contains("Hei") || f.contains("黑") {
    print(f)
}
