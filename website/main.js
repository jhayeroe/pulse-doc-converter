import './styles.css';
import { jsPDF } from 'jspdf';
import { PDFDocument } from 'pdf-lib';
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
let signingFile = null;
let signingBytes = null;
let signingPdf = null;
let signingPreview = null;
let signPageNumber = 1;
let signatureDataUrl = '';
let signatureAspect = 800 / 220;
let signaturePlacements = new Map();
let currentPlacement = null;
let currentPageIsUpright = true;
let isDrawingSignature = false;
let signatureDrag = null;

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
    card.disabled = value || (!activeFile && card.dataset.format !== 'pdf') || (activeFile && isPdf(activeFile) && card.dataset.format === 'pdf') || (activeFile && !isPdf(activeFile) && card.dataset.format === 'sign');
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
    const isSignCard = card.dataset.format === 'sign';
    card.classList.toggle('hidden', isSignCard && !isPdf(file));
    card.classList.toggle('selected', card.dataset.format === outputFormat);
    card.disabled = isPdf(file) ? card.dataset.format === 'pdf' : isSignCard;
  });
  $('#hintLine').textContent = isPdf(file) ? 'PDF pages will be saved as separate JPG files at 200 DPI.' : 'Select PDF or JPG to convert the pasted or selected image.';
}

function clearFile() {
  activeFile = null;
  fileInput.value = '';
  $('#selectedFile').classList.add('hidden');
  $('#statusArea').classList.add('hidden');
  dropzone.classList.remove('compact');
  $('#signCard').classList.add('hidden');
  $('#dropTitle').textContent = 'Drop a file here';
  $('#browseLabel').textContent = 'Choose a file';
  formatCards.forEach(card => { card.disabled = false; card.classList.toggle('hidden', card.dataset.format === 'sign'); card.classList.toggle('selected', card.dataset.format === 'pdf'); });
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


function signatureStatus(message, isError = false) {
  const status = $('#signatureStatus');
  status.textContent = message;
  status.dataset.state = isError ? 'error' : 'normal';
}

function signatureHasPlacement(pageNumber = signPageNumber) {
  return signaturePlacements.has(pageNumber);
}

function currentPdfPageIsUpright(pageNumber = signPageNumber) {
  const page = signingPdf?.getPages()[pageNumber - 1];
  if (!page) return false;
  const angle = ((page.getRotation().angle % 360) + 360) % 360;
  return angle === 0;
}

function updateSignatureOverlay() {
  const overlay = $('#signatureOverlay');
  const frame = $('#pdfPreview');
  if (!signatureDataUrl || !currentPlacement || !signatureHasPlacement() || !currentPageIsUpright) {
    overlay.classList.add('hidden');
    return;
  }
  overlay.src = signatureDataUrl;
  overlay.style.left = `${currentPlacement.x * 100}%`;
  overlay.style.top = `${currentPlacement.y * 100}%`;
  overlay.style.width = `${currentPlacement.width * 100}%`;
  overlay.classList.remove('hidden');
  $('#signatureSize').value = Math.round(currentPlacement.width * 100);
  $('#signatureSizeValue').textContent = `${Math.round(currentPlacement.width * 100)}%`;
}

async function renderSignaturePage() {
  if (!signingPreview || !signingPdf) return;
  const page = await signingPreview.getPage(signPageNumber);
  const initialViewport = page.getViewport({ scale: 1 });
  const panelWidth = Math.max(240, $('#signaturePreviewPanel').clientWidth - 30);
  const scale = Math.min(1.35, panelWidth / initialViewport.width, 590 / initialViewport.height);
  const viewport = page.getViewport({ scale });
  const canvas = $('#pdfPageCanvas');
  const frame = $('#pdfPreview');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  canvas.style.width = `${canvas.width}px`;
  canvas.style.height = `${canvas.height}px`;
  frame.style.width = `${canvas.width}px`;
  frame.style.height = `${canvas.height}px`;
  frame.style.minHeight = '0';
  await page.render({ canvasContext: canvas.getContext('2d', { alpha: false }), viewport, background: '#fff' }).promise;

  $('#signPageNumber').textContent = String(signPageNumber);
  $('#signPageCount').textContent = String(signingPreview.numPages);
  $('#prevSignPage').disabled = signPageNumber <= 1;
  $('#nextSignPage').disabled = signPageNumber >= signingPreview.numPages;
  currentPageIsUpright = currentPdfPageIsUpright();
  currentPlacement = signaturePlacements.get(signPageNumber) || {
    x: 0.58,
    y: 0.79,
    width: Number($('#signatureSize').value) / 100
  };
  $('#placeSignature').disabled = !signatureDataUrl || !currentPageIsUpright;
  $('#saveSignedPdf').disabled = !signatureDataUrl || signaturePlacements.size === 0;
  if (!currentPageIsUpright) {
    signatureStatus('This page is rotated. Choose an upright page to place the signature accurately.', true);
  } else if (!signatureDataUrl) {
    signatureStatus('Draw or upload a signature, then place it on this page.');
  } else if (signatureHasPlacement()) {
    signatureStatus('Signature placed. Drag it on the page or adjust its size.');
  } else {
    signatureStatus('Signature ready. Choose “Place on this page” to add it here.');
  }
  updateSignatureOverlay();
}

async function openSignatureEditor(file) {
  if (!file || !isPdf(file) || busy) return;
  signingFile = file;
  signingBytes = null;
  signingPdf = null;
  signingPreview = null;
  signatureDataUrl = '';
  signatureAspect = 800 / 220;
  signaturePlacements = new Map();
  signPageNumber = 1;
  currentPlacement = null;
  const pad = $('#signaturePad');
  pad.getContext('2d').clearRect(0, 0, pad.width, pad.height);
  $('#signatureFileInput').value = '';
  $('#signatureModal').classList.remove('hidden');
  document.body.classList.add('modal-open');
  $('#signingFilename').textContent = file.name;
  $('#signatureStatus').dataset.state = 'normal';
  $('#placeSignature').disabled = true;
  $('#saveSignedPdf').disabled = true;
  signatureStatus('Loading the PDF preview…');
  await new Promise(resolve => requestAnimationFrame(resolve));
  try {
    signingBytes = new Uint8Array(await file.arrayBuffer());
    signingPdf = await PDFDocument.load(signingBytes);
    signingPreview = await pdfjsLib.getDocument({ data: signingBytes.slice() }).promise;
    await renderSignaturePage();
  } catch (error) {
    console.error('Pulse Doc Converter could not open a PDF for signing:', error);
    signatureStatus('Could not open this PDF. It may be protected or damaged.', true);
    throw error;
  }
}

async function closeSignatureEditor() {
  if (busy) return;
  $('#signatureModal').classList.add('hidden');
  document.body.classList.remove('modal-open');
  if (signingPreview) {
    try { await signingPreview.destroy(); } catch {}
  }
  signingFile = null;
  signingBytes = null;
  signingPdf = null;
  signingPreview = null;
  signatureDataUrl = '';
  signaturePlacements = new Map();
  currentPlacement = null;
}

function setSignatureFromPad() {
  const pad = $('#signaturePad');
  signatureDataUrl = pad.toDataURL('image/png');
  signatureAspect = pad.width / pad.height;
  if (signatureHasPlacement()) updateSignatureOverlay();
  $('#placeSignature').disabled = !currentPageIsUpright;
  $('#saveSignedPdf').disabled = signaturePlacements.size === 0;
  if (!currentPageIsUpright) signatureStatus('This page is rotated. Choose an upright page to place the signature accurately.', true);
  else signatureStatus(signatureHasPlacement() ? 'Signature updated on placed pages.' : 'Signature ready. Choose “Place on this page” to add it.');
}

async function saveSignedPdf() {
  if (!signingFile || !signingBytes || !signatureDataUrl || signaturePlacements.size === 0 || busy) {
    signatureStatus('Draw or upload a signature and place it on at least one page.', true);
    return;
  }
  const outputName = `${cleanName(signingFile.name)}_signed.pdf`;
  setBusy(true, 'Preparing signed PDF…');
  $('#saveSignedPdf').disabled = true;
  $('#closeSignature').disabled = true;
  try {
    const bytes = signingBytes.slice();
    const documentToSave = await PDFDocument.load(bytes);
    const encoded = signatureDataUrl.split(',')[1] || '';
    const binary = atob(encoded);
    const signatureBytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) signatureBytes[index] = binary.charCodeAt(index);
    const image = await documentToSave.embedPng(signatureBytes);
    for (const [pageNumber, placement] of signaturePlacements) {
      const page = documentToSave.getPages()[pageNumber - 1];
      const pageSize = page.getSize();
      const imageWidth = pageSize.width * placement.width;
      const imageHeight = imageWidth / signatureAspect;
      page.drawImage(image, {
        x: pageSize.width * placement.x,
        y: pageSize.height * (1 - placement.y) - imageHeight,
        width: imageWidth,
        height: imageHeight
      });
    }
    const savedBytes = await documentToSave.save();
    const signedBlob = new Blob([savedBytes], { type: 'application/pdf' });
    await saveFiles([{ blob: signedBlob, name: outputName }]);
    signatureStatus(`${outputName} saved. Your original PDF is unchanged.`);
  } catch (error) {
    if (error.name === 'AbortError') signatureStatus('Save canceled. Your original PDF is unchanged.');
    else {
      console.error('Pulse Doc Converter signing error:', error);
      signatureStatus('Could not save this PDF. It may be protected or damaged; your original file is unchanged.', true);
    }
  } finally {
    setBusy(false);
    $('#closeSignature').disabled = false;
    $('#saveSignedPdf').disabled = !signatureDataUrl || signaturePlacements.size === 0;
  }
}

function signaturePoint(event) {
  const pad = $('#signaturePad');
  const rect = pad.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * pad.width / rect.width,
    y: (event.clientY - rect.top) * pad.height / rect.height
  };
}

function addUploadedSignature(file) {
  if (!file || !/^image\/(png|jpeg)$/.test(file.type)) {
    notify('Choose a PNG or JPG signature image.');
    return;
  }
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.onload = () => {
    const pad = $('#signaturePad');
    const context = pad.getContext('2d');
    context.clearRect(0, 0, pad.width, pad.height);
    const scale = Math.min((pad.width * 0.9) / image.naturalWidth, (pad.height * 0.8) / image.naturalHeight);
    const width = image.naturalWidth * scale;
    const height = image.naturalHeight * scale;
    context.drawImage(image, (pad.width - width) / 2, (pad.height - height) / 2, width, height);
    URL.revokeObjectURL(url);
    setSignatureFromPad();
  };
  image.onerror = () => {
    URL.revokeObjectURL(url);
    signatureStatus('Could not read that signature image. Try a PNG or JPG.', true);
  };
  image.src = url;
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
  if (outputFormat === 'sign') {
    openSignatureEditor(activeFile).catch(error => signatureStatus('Could not open this PDF for signing. It may be protected or damaged.', true));
    return;
  }
  convert();
}));

$('#placeSignature').addEventListener('click', () => {
  if (!signatureDataUrl || !currentPageIsUpright) return;
  currentPlacement = {
    x: 0.58,
    y: 0.79,
    width: Number($('#signatureSize').value) / 100
  };
  signaturePlacements.set(signPageNumber, { ...currentPlacement });
  updateSignatureOverlay();
  $('#saveSignedPdf').disabled = false;
  signatureStatus('Signature placed. Drag it on the page or adjust its size.');
});
$('#clearSignature').addEventListener('click', () => {
  const pad = $('#signaturePad');
  pad.getContext('2d').clearRect(0, 0, pad.width, pad.height);
  signatureDataUrl = '';
  signaturePlacements.clear();
  currentPlacement = null;
  $('#signatureOverlay').classList.add('hidden');
  $('#saveSignedPdf').disabled = true;
  $('#placeSignature').disabled = true;
  signatureStatus('Signature cleared. Draw or upload a new one.');
});
$('#uploadSignature').addEventListener('click', () => $('#signatureFileInput').click());
$('#signatureFileInput').addEventListener('change', () => {
  const input = $('#signatureFileInput');
  addUploadedSignature(input.files[0]);
  input.value = '';
});
$('#signaturePad').addEventListener('pointerdown', event => {
  const pad = $('#signaturePad');
  const context = pad.getContext('2d');
  const point = signaturePoint(event);
  isDrawingSignature = true;
  pad.setPointerCapture(event.pointerId);
  context.beginPath();
  context.moveTo(point.x, point.y);
  context.lineWidth = 5;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.strokeStyle = '#17202b';
});
$('#signaturePad').addEventListener('pointermove', event => {
  if (!isDrawingSignature) return;
  const point = signaturePoint(event);
  const context = $('#signaturePad').getContext('2d');
  context.lineTo(point.x, point.y);
  context.stroke();
});
const finishSignatureStroke = () => {
  if (!isDrawingSignature) return;
  isDrawingSignature = false;
  setSignatureFromPad();
};
$('#signaturePad').addEventListener('pointerup', finishSignatureStroke);
$('#signaturePad').addEventListener('pointercancel', finishSignatureStroke);
$('#signatureSize').addEventListener('input', () => {
  const value = Number($('#signatureSize').value);
  $('#signatureSizeValue').textContent = `${value}%`;
  if (!currentPlacement) currentPlacement = { x: 0.58, y: 0.79, width: value / 100 };
  else currentPlacement.width = value / 100;
  if (signatureHasPlacement()) {
    signaturePlacements.set(signPageNumber, { ...currentPlacement });
    updateSignatureOverlay();
  }
});
$('#prevSignPage').addEventListener('click', async () => {
  if (signPageNumber <= 1) return;
  signPageNumber -= 1;
  await renderSignaturePage();
});
$('#nextSignPage').addEventListener('click', async () => {
  if (!signingPreview || signPageNumber >= signingPreview.numPages) return;
  signPageNumber += 1;
  await renderSignaturePage();
});
$('#saveSignedPdf').addEventListener('click', saveSignedPdf);
$('#closeSignature').addEventListener('click', closeSignatureEditor);
$('#signatureModal').addEventListener('click', event => {
  if (event.target === $('#signatureModal')) closeSignatureEditor();
});
$('#signatureOverlay').addEventListener('pointerdown', event => {
  const overlay = $('#signatureOverlay');
  if (overlay.classList.contains('hidden')) return;
  event.preventDefault();
  const rect = overlay.getBoundingClientRect();
  signatureDrag = { x: event.clientX - rect.left, y: event.clientY - rect.top };
  overlay.setPointerCapture(event.pointerId);
});
$('#signatureOverlay').addEventListener('pointermove', event => {
  if (!signatureDrag) return;
  const frame = $('#pdfPreview').getBoundingClientRect();
  const width = currentPlacement.width;
  const overlayHeight = (frame.width * width / signatureAspect) / frame.height;
  currentPlacement.x = Math.max(0, Math.min(1 - width, (event.clientX - frame.left - signatureDrag.x) / frame.width));
  currentPlacement.y = Math.max(0, Math.min(1 - overlayHeight, (event.clientY - frame.top - signatureDrag.y) / frame.height));
  signaturePlacements.set(signPageNumber, { ...currentPlacement });
  updateSignatureOverlay();
});
const finishSignatureDrag = () => { signatureDrag = null; };
$('#signatureOverlay').addEventListener('pointerup', finishSignatureDrag);
$('#signatureOverlay').addEventListener('pointercancel', finishSignatureDrag);
window.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !$('#signatureModal').classList.contains('hidden')) closeSignatureEditor();
});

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
