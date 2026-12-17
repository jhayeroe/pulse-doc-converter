# Pulse Doc Converter

Pulse Doc Converter is a public GitHub Pages website for quick image/PDF conversion, plus a Windows desktop app for Word files.

Website: https://jhayeroe.github.io/pulse-doc-converter/

## Current behavior

- The website accepts pasted or selected images and PDFs. Images can be saved as PDF or JPG; PDF pages can be saved as separate 200-DPI JPG files. No ZIP is created.
- PDF files can receive a visible signature drawn with a mouse or touch screen, or uploaded as a PNG/JPG. Users can place it on upright pages, resize it, and save a separate signed copy. This is a visual signature mark, not a certificate-based digital signature.
- Website conversions happen in the browser. Documents are not uploaded to a conversion server.
- Word `.doc` and `.docx` files are rendered by Microsoft Word through Windows automation, preserving the document's pagination and layout as closely as Word's PDF export allows.
- PDF output is written beside the original Word file with the same base filename.
- JPG output renders every PDF page at 200 DPI and saves separate files (`name_1.jpg`, `name_2.jpg`, …). No ZIP is created.
- Pasted or selected images can be saved as JPG or placed on a PDF page.
- Clipboard images use Save As because they do not have an original file location.

## Requirements

- Windows 10 or 11
- Microsoft Word desktop installed and activated

## Development

```sh
npm install
npm start
```

Build a Windows installer with `npm run dist:win` on Windows. Word automation requires Microsoft Word and will not work on macOS/Linux.

Build the static website with `npm run build:site`. GitHub Actions publishes it to GitHub Pages after changes to the website or its build configuration.

## Privacy

Conversion runs on the user's computer. Documents are not uploaded to a server.
