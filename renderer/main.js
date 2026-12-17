import './styles.css';
import { jsPDF } from 'jspdf';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const $ = selector => document.querySelector(selector);
const wordDrop = $('#wordDrop');
const selectedFile = $('#selectedFile');
const formatCards = [...document.querySelectorAll('.format-card')];
let sourcePath = null;
let outputFormat = 'pdf';
let busy = false;
let toastTimer;

function showToast(message) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 3600);
}

function setStatus(title, message, state = 'success', output = null) {
  $('#statusArea').classList.remove('hidden');
  $('#statusArea').dataset.state = state;
  $('#statusTitle').textContent = title;
  $('#statusText').textContent = message;
  $('#statusIcon').textContent = state === 'success' ? '✓' : state === 'error' ? '!' : '•';
  const open = $('#openOutput');
  open.classList.toggle('hidden', !output);
  open.onclick = output ? () => window.pulse.openFolder(output) : null;
}

function setBusy(value, message = 'Converting your document…') {
  busy = value;
  formatCards.forEach(card => { card.disabled = value; });
  $('#chooseImage').disabled = value;
  wordDrop.disabled = value;
  $('#progressTrack').classList.toggle('hidden', !value);
  $('#progressBar').classList.toggle('indeterminate', value);
  if (value) setStatus('Working on it', message, 'working');
}

function baseName(filePath) {
  return filePath.split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
}

function updateSelectedFile(filePath) {
  sourcePath = filePath;
  $('#fileName').textContent = filePath.split(/[\\/]/).pop();
  $('#fileSize').textContent = 'Ready to convert';
  selectedFile.classList.remove('hidden');
  wordDrop.classList.add('compact');
  $('#statusArea').classList.add('hidden');
}

function clearSelectedFile() {
  sourcePath = null;
  selectedFile.classList.add('hidden');
  wordDrop.classList.remove('compact');
  $('#statusArea').classList.add('hidden');
}

function setFormat(format, autoConvert = true) {
  outputFormat = format;
  formatCards.forEach(card => card.classList.toggle('selected', card.dataset.format === format));
  if (sourcePath && autoConvert) convertWord();
}

async function selectWord() {
  const filePath = await window.pulse.openWord();
  if (filePath) updateSelectedFile(filePath);
}

async function convertWord() {
  if (!sourcePath || busy) return;
  const currentPath = sourcePath;
  setBusy(true, outputFormat === 'pdf' ? 'Exporting with Microsoft Word…' : 'Preparing each page at 200 DPI…');
  let tempPath;
  try {
    const converted = await window.pulse.convertWord(currentPath);
    tempPath = converted.tempPath;
    if (outputFormat === 'pdf') {
      const saved = await window.pulse.copyPdf(tempPath, converted.outputPath);
      if (!saved) {
        setStatus('Canceled', 'The existing output file was kept.', 'working');
        return;
      }
      setStatus('PDF is ready', `${baseName(converted.outputPath)}.pdf saved beside the original.`, 'success', converted.outputPath);
    } else {
      const bytes = new Uint8Array(await window.pulse.readBytes(tempPath));
      const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;
      const pages = [];
      for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
        const page = await pdf.getPage(pageNo);
        const viewport = page.getViewport({ scale: 200 / 72 });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const context = canvas.getContext('2d', { alpha: false });
        await page.render({ canvasContext: context, viewport, background: '#fff' }).promise;
        pages.push(canvas.toDataURL('image/jpeg', 0.94).split(',')[1]);
        canvas.width = 0;
        canvas.height = 0;
      }
      const outputs = await window.pulse.saveJpgPages(`${converted.outputPath.replace(/\.pdf$/i, '.jpg')}`, pages);
      if (!outputs) {
        setStatus('Canceled', 'The existing JPG files were kept.', 'working');
        return;
      }
      setStatus('JPG pages are ready', `${outputs.length} separate image${outputs.length === 1 ? '' : 's'} saved beside the original.`, 'success', outputs[0]);
    }
  } catch (error) {
    setStatus('Conversion didn’t finish', error.message || 'Please check the file and try again.', 'error');
  } finally {
    if (tempPath) await window.pulse.cleanupTemp(tempPath).catch(() => {});
    setBusy(false);
  }
}

function loadImageFromBytes(bytes, mime = 'image/png') {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    const image = new Image();
    image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Hindi mabasa ang image file.')); };
    image.src = url;
  });
}

async function imageToBytes(bytes, mime, format, outputPath) {
  const image = await loadImageFromBytes(bytes, mime);
  if (format === 'jpg') {
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    canvas.getContext('2d', { alpha: false }).drawImage(image, 0, 0);
    const base64 = canvas.toDataURL('image/jpeg', 0.94).split(',')[1];
    return window.pulse.saveBytes(outputPath, base64);
  }
  const orientation = image.naturalWidth > image.naturalHeight ? 'landscape' : 'portrait';
  const pdf = new jsPDF({ orientation, unit: 'pt', format: [image.naturalWidth, image.naturalHeight], compress: true });
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  canvas.getContext('2d', { alpha: false }).drawImage(image, 0, 0);
  pdf.addImage(canvas.toDataURL('image/jpeg', 0.94), 'JPEG', 0, 0, image.naturalWidth, image.naturalHeight);
  const data = pdf.output('datauristring').split(',')[1];
  return window.pulse.saveBytes(outputPath, data);
}

async function convertImageFile(filePath) {
  if (busy) return;
  setBusy(true, `Creating ${outputFormat.toUpperCase()} output…`);
  try {
    const bytes = await window.pulse.readBytes(filePath);
    const ext = filePath.split('.').pop().toLowerCase();
    const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : ext === 'bmp' ? 'image/bmp' : 'image/png';
    const targetPath = filePath.replace(/\.[^.]+$/, `.${outputFormat}`);
    const saved = await imageToBytes(bytes, mime, outputFormat, targetPath);
    if (!saved) {
      setStatus('Canceled', 'The existing output file was kept.', 'working');
      return;
    }
    setStatus(`${outputFormat.toUpperCase()} is ready`, `${baseName(targetPath)}.${outputFormat} saved beside the original.`, 'success', targetPath);
  } catch (error) {
    setStatus('Conversion didn’t finish', error.message || 'Please check the image and try again.', 'error');
  } finally {
    setBusy(false);
  }
}

async function convertPastedImage(file) {
  if (busy) return;
  setBusy(true, `Creating ${outputFormat.toUpperCase()} from clipboard…`);
  try {
    const bytes = await file.arrayBuffer();
    const targetPath = await window.pulse.saveClipboard(outputFormat);
    if (!targetPath) return;
    const saved = await imageToBytes(bytes, file.type || 'image/png', outputFormat, targetPath);
    if (!saved) {
      setStatus('Canceled', 'The existing output file was kept.', 'working');
      return;
    }
    setStatus(`${outputFormat.toUpperCase()} is ready`, `${baseName(targetPath)}.${outputFormat} saved.`, 'success', targetPath);
  } catch (error) {
    setStatus('Conversion didn’t finish', error.message || 'Please paste the image again and retry.', 'error');
  } finally {
    setBusy(false);
  }
}

wordDrop.addEventListener('click', selectWord);
wordDrop.addEventListener('dragover', event => { event.preventDefault(); wordDrop.classList.add('dragover'); });
wordDrop.addEventListener('dragleave', () => wordDrop.classList.remove('dragover'));
wordDrop.addEventListener('drop', event => {
  event.preventDefault();
  wordDrop.classList.remove('dragover');
  const firstFile = event.dataTransfer.files[0];
  const filePath = firstFile ? window.pulse.filePathForDrop(firstFile) : null;
  if (filePath && /\.docx?$/i.test(filePath)) updateSelectedFile(filePath);
  else showToast('Drop a .doc or .docx file to get started.');
});

formatCards.forEach(card => card.addEventListener('click', () => setFormat(card.dataset.format)));
$('#clearFile').addEventListener('click', clearSelectedFile);
$('#chooseImage').addEventListener('click', async () => {
  const filePath = await window.pulse.openImage();
  if (filePath) convertImageFile(filePath);
});
$('#themeButton').addEventListener('click', () => {
  const isDark = document.documentElement.dataset.theme !== 'dark';
  document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
  localStorage.setItem('pulse-theme', isDark ? 'dark' : 'light');
});
if (localStorage.getItem('pulse-theme') === 'dark') document.documentElement.dataset.theme = 'dark';

window.addEventListener('paste', event => {
  const image = [...(event.clipboardData?.items || [])].find(item => item.type.startsWith('image/'));
  if (image) {
    event.preventDefault();
    convertPastedImage(image.getAsFile());
  }
});

window.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'o') {
    event.preventDefault();
    selectWord();
  }
});
