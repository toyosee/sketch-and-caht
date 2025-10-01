// Initialize Fabric canvas
const canvas = new fabric.Canvas('c', { isDrawingMode: false, selection: true });

// Function to resize fabric canvas
function resizeCanvas() {
    const container = document.getElementById("canvas-container");
    canvas.setWidth(container.offsetWidth);
    canvas.setHeight(container.offsetHeight);
    canvas.renderAll();
}

// document.getElementById("toolbar-toggle").addEventListener("click", () => {
//   document.getElementById("toolbar").classList.toggle("expanded");
// });


// Call on load + resize
window.addEventListener("resize", resizeCanvas);
resizeCanvas();

canvas.setWidth(window.innerWidth - 270);
canvas.setHeight(window.innerHeight);

let currentTool = 'select', isDrawing = false, previewObject = null, startX, startY;
let undoStack = [], redoStack = [], backgroundImage = null;
let canvasID = null; // For server versioning

// --- Colors & Brushes ---
const colorPicker = document.getElementById('colorPicker');
const fillPicker = document.getElementById('fillColorPicker');
let currentStrokeColor = colorPicker.value;
let currentFillColor = fillPicker.value;

colorPicker.addEventListener('input', () => currentStrokeColor = colorPicker.value);
fillPicker.addEventListener('input', () => currentFillColor = fillPicker.value);

const brushSizeInput = document.getElementById('brushSize');
brushSizeInput.addEventListener('input', () => {
    if (['brush', 'eraser', 'highlighter'].includes(currentTool))
        canvas.freeDrawingBrush.width = parseInt(brushSizeInput.value);
});

// --- Text Controls ---
const textSizeInput = document.getElementById('textSize');
const fontFamilySelect = document.getElementById('fontFamily');
const textColorInput = document.getElementById('textColor');

canvas.on('selection:created', updateTextControls);
canvas.on('selection:updated', updateTextControls);

function updateTextControls() {
    const active = canvas.getActiveObject();
    if (active && active.type === 'i-text') {
        textSizeInput.value = active.fontSize;
        fontFamilySelect.value = active.fontFamily;
        textColorInput.value = active.fill;
    }
}

textSizeInput.addEventListener('input', () => {
    const active = canvas.getActiveObject();
    if (active && active.type === 'i-text') {
        active.fontSize = parseInt(textSizeInput.value);
        canvas.renderAll();
        saveState();
        broadcastCanvasUpdate();
    }
});
fontFamilySelect.addEventListener('change', () => {
    const active = canvas.getActiveObject();
    if (active && active.type === 'i-text') {
        active.fontFamily = fontFamilySelect.value;
        canvas.renderAll();
        saveState();
        broadcastCanvasUpdate();
    }
});
textColorInput.addEventListener('input', () => {
    const active = canvas.getActiveObject();
    if (active && active.type === 'i-text') {
        active.set('fill', textColorInput.value);
        canvas.renderAll();
        saveState();
        broadcastCanvasUpdate();
    }
});

// --- Tool Selection ---
function setTool(tool) {
    currentTool = tool;
    canvas.isDrawingMode = ['brush', 'eraser', 'highlighter'].includes(tool);
    canvas.selection = (tool === 'select');
    canvas.forEachObject(obj => obj.selectable = (tool === 'select'));
    document.querySelectorAll('#toolbar button').forEach(btn => btn.classList.remove('active'));
    const activeBtn = document.getElementById('tool-' + tool);
    if (activeBtn) activeBtn.classList.add('active');

    switch (tool) {
        case 'brush': setupBrush(); canvas.defaultCursor = 'crosshair'; break;
        case 'eraser': setupEraser(); canvas.defaultCursor = 'crosshair'; break;
        case 'highlighter': setupHighlighter(); canvas.defaultCursor = 'crosshair'; break;
        default: canvas.defaultCursor = 'default';
    }
}

function setupBrush() { canvas.freeDrawingBrush.width = parseInt(brushSizeInput.value); canvas.freeDrawingBrush.color = currentStrokeColor; canvas.freeDrawingBrush.shadow = null; }
function setupEraser() { canvas.freeDrawingBrush.width = parseInt(brushSizeInput.value); canvas.freeDrawingBrush.color = '#ffffff'; canvas.freeDrawingBrush.shadow = null; }
function setupHighlighter() { canvas.freeDrawingBrush.width = parseInt(brushSizeInput.value); canvas.freeDrawingBrush.color = currentStrokeColor; canvas.freeDrawingBrush.shadow = { blur: 15, color: currentStrokeColor, offsetX: 0, offsetY: 0 }; }

// --- Delete selection ---
function deleteSelection() {
    const activeObject = canvas.getActiveObject();
    if (activeObject) {
        canvas.remove(activeObject);
        canvas.discardActiveObject();
        canvas.renderAll();
        saveState();
        broadcastCanvasUpdate();
    }
}

document.addEventListener('keydown', function (e) {
    const active = canvas.getActiveObject();
    
    if (!active) return; // nothing selected
    if (e.key === 'Delete' || e.key === 'Backspace' && active.type !== 'i-text') {
        deleteSelection();
    }
});

// --- Mouse drawing ---
canvas.on('mouse:down', function (opt) {
    const pointer = canvas.getPointer(opt.e);
    startX = pointer.x; startY = pointer.y;
    const sides = parseInt(document.getElementById('polygonSides').value);

    if (currentTool === 'line') previewObject = new fabric.Line([startX, startY, startX, startY], { stroke: currentStrokeColor, strokeWidth: 2, selectable: false, evented: false });
    if (currentTool === 'rect') previewObject = new fabric.Rect({ left: startX, top: startY, width: 0, height: 0, fill: currentFillColor, stroke: currentStrokeColor, strokeWidth: 2, selectable: false, evented: false });
    if (currentTool === 'circle') previewObject = new fabric.Ellipse({ left: startX, top: startY, originX: 'center', originY: 'center', rx: 0, ry: 0, fill: currentFillColor, stroke: currentStrokeColor, strokeWidth: 2, selectable: false, evented: false });
    if (currentTool === 'polygon' || currentTool === 'star') {
        const points = currentTool === 'polygon' ? regularPolygonPoints(sides, 50) : starPoints(sides, 50);
        previewObject = new fabric.Polygon(points, { left: startX, top: startY, fill: currentFillColor, stroke: currentStrokeColor, strokeWidth: 2, selectable: false, evented: false });
    }
    if (currentTool === 'text') {
        const text = new fabric.IText('Edit me', { left: pointer.x, top: pointer.y, fontSize: parseInt(textSizeInput.value), fontFamily: fontFamilySelect.value, fill: textColorInput.value, editable: true });
        canvas.add(text); setTool('select'); saveState(); broadcastCanvasUpdate();
    }
    if (previewObject) canvas.add(previewObject);
    isDrawing = !!previewObject;
});

canvas.on('mouse:move', function (opt) {
    if (!isDrawing || !previewObject) return;
    const pointer = canvas.getPointer(opt.e);
    const width = Math.abs(pointer.x - startX), height = Math.abs(pointer.y - startY);
    if (currentTool === 'line') previewObject.set({ x2: pointer.x, y2: pointer.y });
    if (currentTool === 'rect') previewObject.set({ width: width, height: height, left: Math.min(pointer.x, startX), top: Math.min(pointer.y, startY) });
    if (currentTool === 'circle') previewObject.set({ rx: width / 2, ry: height / 2, left: (pointer.x + startX) / 2, top: (pointer.y + startY) / 2 });
    canvas.renderAll();
});

canvas.on('mouse:up', function () {
    if (previewObject) previewObject.set({ selectable: true, evented: true });
    previewObject = null; isDrawing = false; saveState(); broadcastCanvasUpdate();
});

// --- Undo / Redo ---
function saveState() { 
    redoStack = []; 
    undoStack.push(JSON.stringify(canvas.toJSON())); 
    if (undoStack.length > 50) undoStack.shift(); 
    broadcastCanvasUpdate(); 
}
function undo() { 
    if (undoStack.length > 1) { 
        redoStack.push(undoStack.pop()); 
        canvas.loadFromJSON(undoStack[undoStack.length - 1], canvas.renderAll.bind(canvas)); 
        broadcastCanvasUpdate(); 
    } 
}
function redo() { 
    if (redoStack.length > 0) { 
        const state = redoStack.pop(); 
        undoStack.push(state); 
        canvas.loadFromJSON(state, canvas.renderAll.bind(canvas)); 
        broadcastCanvasUpdate(); 
    } 
}

// --- Zoom ---
function zoomIn() { canvas.setZoom(canvas.getZoom() * 1.2); }
function zoomOut() { canvas.setZoom(canvas.getZoom() / 1.2); }

// --- Save / Load ---
function savePNG() { const dataURL = canvas.toDataURL({ format: 'png' }); const a = document.createElement('a'); a.href = dataURL; a.download = 'canvas.png'; a.click(); }
function saveJSON() { const json = canvas.toJSON(); const a = document.createElement('a'); a.href = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(json)); a.download = 'canvas.json'; a.click(); }
function saveSVG() { const svg = canvas.toSVG(); const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'canvas.svg'; a.click(); }

// --- Clear / Background ---
function clearCanvas() { canvas.getObjects().forEach(o => canvas.remove(o)); if (backgroundImage) canvas.add(backgroundImage); saveState(); broadcastCanvasUpdate(); }
function loadBackground() { 
    const input = document.createElement('input'); input.type = 'file'; input.accept = 'image/*'; 
    input.onchange = (e) => { 
        const file = e.target.files[0]; 
        const reader = new FileReader(); 
        reader.onload = function (f) { 
            fabric.Image.fromURL(f.target.result, function (img) { 
                img.selectable = false; img.evented = false; 
                img.scaleToWidth(canvas.width); img.scaleToHeight(canvas.height); 
                if (backgroundImage) canvas.remove(backgroundImage); 
                backgroundImage = img; canvas.add(backgroundImage); canvas.sendToBack(backgroundImage); canvas.renderAll(); 
                broadcastCanvasUpdate();
            }); 
        }; 
        reader.readAsDataURL(file); 
    }; 
    input.click(); 
}


// --- Canvas Resize ---
window.addEventListener('resize', () => { canvas.setWidth(window.innerWidth - 270); canvas.setHeight(window.innerHeight); if (backgroundImage) backgroundImage.scaleToWidth(canvas.width); canvas.renderAll(); });

// --- Step 1: Prompt user for a name ---
let baseName = "";
let username = "";       // full unique username
let hasNewMessage = false;

// for public deployment
// If using HTTP
const socket = io("http://10.206.196.155:5000");
// // Or if using HTTPS
// const socket = io("https://yourdomain.com");


// --- SocketIO Collaboration ---
// const socket = io();
const canvasRoom = "global_room";
socket.emit("join_room", { room: canvasRoom });

// generating random numbers for usernames 
function generateUniqueUsername(baseName) {
    const randomNum = Math.floor(1000 + Math.random() * 9000); // generates 1000–9999
    return `${baseName}_${randomNum}`;
}

// Chat toggle
const chatToggle = document.getElementById("chat-toggle-btn");
const chatPanel = document.getElementById("chat-panel");
const closeChatBtn = document.getElementById("close-chat");

// --- Badge element on chat button ---
const chatBadge = document.createElement("span");
chatBadge.className = "chat-badge";
chatToggle.appendChild(chatBadge);
updateBadge();

// --- Toggle chat panel ---
chatToggle.addEventListener("click", () => {
    // Prompt for username if not set
    if (!username) {
        while (!baseName) {
            baseName = prompt("Enter your name for the chat:")?.trim();
        }
        username = generateUniqueUsername(baseName);  // generate only once
    }

    // Toggle panel
    const isOpen = chatPanel.style.display === "flex";
    chatPanel.style.display = isOpen ? "none" : "flex";
    chatPanel.style.flexDirection = "column";

    // If opening the panel, clear new message badge
    if (!isOpen) {
        hasNewMessage = false;
        updateBadge();
    }
});

closeChatBtn.addEventListener("click", () => {
    chatPanel.style.display = "none";
});

// Chat functionality
const chatInput = document.getElementById("chat-input");
const chatMessages = document.getElementById("chat-messages");

// --- Send chat message on Enter key ---
chatInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
        e.preventDefault();  // Prevent newline in input
        sendMessage();
    }
});

function sendMessage() {
    const message = chatInput.value.trim();
    if (!message) return;
    socket.emit("chat_message", { room: canvasRoom, message: message, username: username }); // use fixed username
    chatInput.value = "";
    // --- Step 3: Show notification ---
    // showNotification(`You sent: "${message}"`);
}

// Listen for incoming messages
socket.on("chat_message", data => {
    const msgElem = document.createElement("div");
    msgElem.textContent = `${data.username}: ${data.message}`;
    chatMessages.appendChild(msgElem);
    chatMessages.scrollTop = chatMessages.scrollHeight;

    // Show badge if chat panel not open and the message is from another user
    if (data.username !== username && chatPanel.style.display !== "flex") {
        hasNewMessage = true;
        updateBadge();
    }
});


// --- Update red badge indicator ---
function updateBadge() {
    if (hasNewMessage) {
        chatBadge.style.display = "inline-block";
    } else {
        chatBadge.style.display = "none";
    }
}

// --- Simple notification function ---
function showNotification(text) {
    const notification = document.createElement("div");
    notification.className = "chat-notification";
    notification.textContent = text;
    document.body.appendChild(notification);

    // Auto-remove after 2 seconds
    setTimeout(() => {
        notification.remove();
    }, 2000);
}


socket.on("canvas_update", (data) => {
    if (!data || !data.canvas_json) return;
    canvas.loadFromJSON(data.canvas_json, canvas.renderAll.bind(canvas));
});

// --- Broadcast updates ---
function broadcastCanvasUpdate() {
    const json = canvas.toJSON();
    socket.emit("canvas_update", { room: canvasRoom, canvas_json: json });
}

// --- Save to Cloud / Version History ---
async function saveToCloud() {
    const response = await fetch("/save_canvas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ canvas_id: canvasID, canvas_json: canvas.toJSON() })
    });
    const data = await response.json();
    if (data.status === "success") {
        canvasID = data.canvas_id;
        alert(`Canvas saved! Version link: ${data.link}`);
    } else {
        alert("Error saving canvas");
    }
}

async function loadVersion(canvas_id, version) {
    const response = await fetch(`/load_canvas/${canvas_id}/${version}`);
    const data = await response.json();
    if (data.canvas_json) {
        canvas.loadFromJSON(data.canvas_json, canvas.renderAll.bind(canvas));
        canvasID = data.canvas_id;
    } else {
        alert("Failed to load version");
    }
}

// Prompt user to load a specific version
async function showVersionHistory() {
    if (!canvasID) {
        alert("No canvas has been saved to cloud yet.");
        return;
    }

    const numVersions = await fetch(`/load_canvas/${canvasID}/latest_version_number`)
        .then(res => res.json())
        .then(data => data.latest_version || 0);

    if (numVersions === 0) {
        alert("No saved versions found for this canvas.");
        return;
    }

    const version = prompt(`Enter version number to load (1 - ${numVersions}):`);
    const versionNumber = parseInt(version);
    if (versionNumber >= 1 && versionNumber <= numVersions) {
        loadVersion(canvasID, versionNumber);
    } else {
        alert("Invalid version number.");
    }
}


// --- Regular / Star Polygon ---
function regularPolygonPoints(sides, radius) { const pts = []; for (let i = 0; i < sides; i++) { const angle = (2 * Math.PI * i) / sides; pts.push({ x: radius * Math.cos(angle), y: radius * Math.sin(angle) }); } return pts; }
function starPoints(points, radius) { const pts = []; for (let i = 0; i < 2 * points; i++) { const r = i % 2 === 0 ? radius : radius / 2; const angle = (Math.PI * i) / points; pts.push({ x: r * Math.cos(angle), y: r * Math.sin(angle) }); } return pts; }

// --- Initial setup ---
saveState();
setTool('select');
