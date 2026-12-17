# Pulse Doc Converter

Windows laptop app for converting Word documents to PDF or separate page images.

## Current behavior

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

## Privacy

Conversion runs on the user's computer. Documents are not uploaded to a server.
