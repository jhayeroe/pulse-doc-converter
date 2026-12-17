import './styles.css';
import { jsPDF } from 'jspdf';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const $ = selector => document.querySelector(selector);
const dropzone = $('#dropzone');
const fileInput = $('#fileInput');
const formatCards = [...document.querySelectorAll('.format-card')];
let activeFile = null;
let outputFormat = 'pdf';
let outputFolder = null;
let busy = false;
let toastTimer;

function notify(message) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 3600);
}

function setStatus(title, message, state = 'success') {
  const area = $('#statusArea');
  area.classList.remove('hidden');
  area.dataset.state = state;
  $('#statusTitle').textContent = title;
  $('#statusText').textContent = message;
  $('#statusIcon').textContent = state === 'success' ? '✓' : state === 'error' ? '!' : '•';
}

function setBusy(value, text = 'Converting in your browser…') {
  busy = value;
  formatCards.forEach(card => {
    card.disabled = value || (!activeFile && card.dataset.format !== 'pdf') || (activeFile && isPdf(activeFile) && card.dataset.format === 'pdf');
  });
  $('#chooseFolder').disabled = value;
  $('#pasteButton').disabled = value;
  $('#progressTrack').classList.toggle('hidden', !value);
  $('#progressBar').classList.toggle('indeterminate', value);
  if (value) setStatus('Working on it', text, 'working');
}

function formatSize(bytes) {
  return bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`;
}

function cleanName(name) {
  return name.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]/g, '_') || 'Pulse-conversion';
}

function isPdf(file) {
  return file.type === 'application/pdf' || file.name?.toLowerCase().endsWith('.pdf');
}

function isImage(file) {
  return file.type.startsWith('image/') || /\.(png|jpe?g|webp|bmp)$/i.test(file.name || '');
}

function setFile(file) {
  if (!file || (!isPdf(file) && !isImage(file))) {
    notify('Use an image or PDF file.');
    return;
  }
  activeFile = file;
  $('#fileName').textContent = file.name || 'Pasted image';
  $('#fileDetails').textContent = `${isPdf(file) ? 'PDF document' : 'Image'} · ${formatSize(file.size || 0)}`;
  $('#fileBadge').textContent = isPdf(file) ? 'PDF' : 'IMG';
  $('#fileBadge').classList.toggle('pdf-badge', isPdf(file));
  $('#selectedFile').classList.remove('hidden');
  dropzone.classList.add('compact');
  $('#dropTitle').textContent = 'File ready — click to replace';
  $('#browseLabel').textContent = 'Replace file';
  $('#statusArea').classList.add('hidden');
  outputFormat = isPdf(file) ? 'jpg' : 'pdf';
  formatCards.forEach(card => {
    card.classList.toggle('selected', card.dataset.format === outputFormat);
    card.disabled = isPdf(file) && card.dataset.format === 'pdf';
  });
  $('#hintLine').textContent = isPdf(file) ? 'PDF pages will be saved as separate JPG files at 200 DPI.' : 'Select PDF or JPG to convert the pasted or selected image.';
}

function clearFile() {
  activeFile = null;
  fileInput.value = '';
  $('#selectedFile').classList.add('hidden');
  $('#statusArea').classList.add('hidden');
  dropzone.classList.remove('compact');
  $('#dropTitle').textContent = 'Drop a file here';
  $('#browseLabel').textContent = 'Choose a file';
  formatCards.forEach(card => { card.disabled = false; card.classList.toggle('selected', card.dataset.format === 'pdf'); });
  outputFormat = 'pdf';
}

function blobFromImage(file) {
  if (file.type === 'image/jpeg' || file.type === 'image/png') return file;
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      canvas.getContext('2d', { alpha: false }).drawImage(image, 0, 0);
      canvas.toBlob(blob => {
        URL.revokeObjectURL(url);
        if (blob) resolve(blob); else reject(new Error('Could not prepare the image.'));
      }, 'image/jpeg', 0.94);
    };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read this image.')); };
    image.src = url;
  });
}

async function imageToPdf(file) {
  const imageBlob = await blobFromImage(file);
  const imageUrl = URL.createObjectURL(imageBlob);
  try {
    const image = await new Promise((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = reject;
      element.src = imageUrl;
    });
    const orientation = image.naturalWidth > image.naturalHeight ? 'landscape' : 'portrait';
    const pdf = new jsPDF({ orientation, unit: 'pt', format: [image.naturalWidth, image.naturalHeight], compress: true });
    const imageBytes = new Uint8Array(await imageBlob.arrayBuffer());
    pdf.addImage(imageBytes, imageBlob.type === 'image/png' ? 'PNG' : 'JPEG', 0, 0, image.naturalWidth, image.naturalHeight);
    return pdf.output('blob');
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}

async function pdfToJpgs(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;
  const images = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
    const page = await pdf.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 200 / 72 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const context = canvas.getContext('2d', { alpha: false });
    await page.render({ canvasContext: context, viewport, background: '#fff' }).promise;
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.94));
    if (!blob) throw new Error(`Could not render page ${pageNumber}.`);
    images.push({ blob, name: `${cleanName(file.name || 'PDF')}_${pageNumber}.jpg` });
    canvas.width = 0;
    canvas.height = 0;
  }
  return images;
}

async function saveFiles(files) {
  if (outputFolder) {
    const existing = [];
    for (const file of files) {
      try {
        await outputFolder.getFileHandle(file.name);
        existing.push(file.name);
      } catch {}
    }
    if (existing.length && !window.confirm(`Replace ${existing.length === 1 ? existing[0] : `${existing.length} existing files`} in “${outputFolder.name}”?`)) {
      throw new DOMException('Save canceled. Existing files were kept.', 'AbortError');
    }
    for (const file of files) {
      const handle = await outputFolder.getFileHandle(file.name, { create: true });
      const writable = await handle.createWritable();
      await writable.write(file.blob);
      await writable.close();
    }
    return;
  }
  for (const file of files) {
    const url = URL.createObjectURL(file.blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = file.name;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    await new Promise(resolve => setTimeout(resolve, 350));
  }
}

async function convert() {
  if (!activeFile || busy) return;
  const file = activeFile;
  const pdfInput = isPdf(file);
  if (pdfInput && outputFormat !== 'jpg') {
    setStatus('Choose JPG output', 'This website converts PDF pages into JPG images.', 'error');
    return;
  }
  setBusy(true, pdfInput ? 'Rendering PDF pages at 200 DPI…' : `Creating ${outputFormat.toUpperCase()}…`);
  try {
    let outputs;
    if (pdfInput) {
      outputs = await pdfToJpgs(file);
    } else if (outputFormat === 'pdf') {
      const blob = await imageToPdf(file);
      outputs = [{ blob, name: `${cleanName(file.name || 'Pasted-image')}.pdf` }];
    } else {
      const blob = await blobFromImage(file);
      outputs = [{ blob, name: `${cleanName(file.name || 'Pasted-image')}.jpg` }];
    }
    await saveFiles(outputs);
    const detail = pdfInput
      ? `${outputs.length} separate JPG page${outputs.length === 1 ? '' : 's'} saved at 200 DPI. No ZIP was created.`
      : `${outputs[0].name} saved${outputFolder ? ' to your chosen folder' : ' to your downloads'}.`;
    setStatus('Conversion ready', detail, 'success');
  } catch (error) {
    if (error.name === 'AbortError') setStatus('Canceled', 'Existing files were kept.', 'working');
    else {
      console.error('Pulse Doc Converter conversion error:', error);
      setStatus('Conversion didn’t finish', 'We couldn’t process this file. Please try another image or PDF, then convert again.', 'error');
    }
  } finally {
    setBusy(false);
  }
}

async function pasteFromClipboard() {
  if (!navigator.clipboard?.read) {
    notify('Press Ctrl+V anywhere on this page to paste an image or copied PDF.');
    return;
  }
  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const type = item.types.find(value => value.startsWith('image/') || value === 'application/pdf');
      if (type) {
        const blob = await item.getType(type);
        setFile(new File([blob], type === 'application/pdf' ? 'Pasted-file.pdf' : `Pasted-image.${type.split('/')[1]}`, { type }));
        return;
      }
    }
    notify('No image or PDF found in the clipboard.');
  } catch {
    notify('Allow clipboard access, or press Ctrl+V after copying your image or PDF.');
  }
}

async function chooseFolder() {
  if (!window.showDirectoryPicker) {
    notify('Folder saving is not supported in this browser. Files will download normally.');
    return;
  }
  try {
    outputFolder = await window.showDirectoryPicker({ mode: 'readwrite' });
    $('#chooseFolder').textContent = 'Folder selected ✓';
    $('#chooseFolder').classList.add('folder-selected');
    notify(`Converted files will save to ${outputFolder.name}.`);
  } catch (error) {
    if (error.name !== 'AbortError') notify('Could not select a folder.');
  }
}

function receiveFiles(files) {
  const file = [...files].find(item => isPdf(item) || isImage(item));
  if (file) setFile(file);
  else notify('Paste, drop, or choose an image or PDF file.');
}

dropzone.addEventListener('click', event => { if (!event.target.closest('#browseButton')) fileInput.click(); });
$('#browseButton').addEventListener('click', () => fileInput.click());
dropzone.addEventListener('dragover', event => { event.preventDefault(); dropzone.classList.add('dragover'); });
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
dropzone.addEventListener('drop', event => {
  event.preventDefault();
  dropzone.classList.remove('dragover');
  receiveFiles(event.dataTransfer.files);
});
fileInput.addEventListener('change', () => receiveFiles(fileInput.files));
window.addEventListener('paste', event => {
  const files = [...(event.clipboardData?.files || [])];
  const items = [...(event.clipboardData?.items || [])].map(item => item.kind === 'file' ? item.getAsFile() : null).filter(Boolean);
  const file = [...files, ...items].find(item => item && (isPdf(item) || isImage(item)));
  if (file) {
    event.preventDefault();
    setFile(file);
  }
});

formatCards.forEach(card => card.addEventListener('click', () => {
  if (!activeFile || busy) return;
  outputFormat = card.dataset.format;
  formatCards.forEach(item => item.classList.toggle('selected', item === card));
  convert();
}));
$('#pasteButton').addEventListener('click', pasteFromClipboard);
$('#chooseFolder').addEventListener('click', chooseFolder);
$('#clearFile').addEventListener('click', clearFile);
$('#themeButton').addEventListener('click', () => {
  const dark = document.documentElement.dataset.theme !== 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  localStorage.setItem('pulse-theme', dark ? 'dark' : 'light');
});
if (localStorage.getItem('pulse-theme') === 'dark') document.documentElement.dataset.theme = 'dark';
if (!window.showDirectoryPicker) $('#chooseFolder').textContent = 'Files download automatically';

window.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'v') {
    // Let the browser deliver the paste event; it contains the clipboard file when available.
  }
});
