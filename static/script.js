// THE GOOD STUFF BELOW

// -----------------------
// 3DPrintIQ Frontend – Real Data Only
// -----------------------

// DOM refs
let video;
let detectButton;
let emergencyButton;
let statusIndicator;
let detectionLog;

// State
let isDetecting = false;
let detectionInterval = null;        // for periodic AI scans when Detect button is ON
const DETECTION_INTERVAL_MS = 10000; // every 10s when detection is active

// -----------------------
// Utility: Logs
// -----------------------
function addLog(time, message, type = "info") {
    if (!detectionLog) return;

    const logEntry = document.createElement("div");
    logEntry.className = "log-entry" + (type === "warning" ? " warning" : "");

    const dotDiv = document.createElement("div");
    dotDiv.className = "log-dot " + type;

    const textDiv = document.createElement("div");
    textDiv.className = "log-text";

    const timeP = document.createElement("p");
    timeP.className = "log-time";
    timeP.textContent = time;

    const messageP = document.createElement("p");
    messageP.className = "log-message";
    messageP.textContent = message;

    textDiv.appendChild(timeP);
    textDiv.appendChild(messageP);

    const contentDiv = document.createElement("div");
    contentDiv.className = "log-entry-content";
    contentDiv.appendChild(dotDiv);
    contentDiv.appendChild(textDiv);

    logEntry.appendChild(contentDiv);

    // newest at top
    detectionLog.insertBefore(logEntry, detectionLog.firstChild);
}

function getCurrentTime() {
    const now = new Date();
    return now.toTimeString().slice(0, 8); // HH:MM:SS
}

// -----------------------
// Camera + AI analysis
// -----------------------
function captureAndAnalyzeOnce() {
    try {
        if (!video || !video.videoWidth || !video.videoHeight) {
            console.warn("Video not ready yet for capture.");
            return;
        }

        const canvas = document.createElement("canvas");
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
            console.warn("Could not get 2D context from canvas.");
            return;
        }

        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imageData = canvas.toDataURL("image/jpeg");

        // Send to backend for analysis
        fetch("/process_image", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ image_data: imageData })
        })
            .then((res) => res.json())
            .then((data) => {
                if (data.error) {
                    console.error("Error from /process_image:", data.error);
                    addLog(getCurrentTime(), "Analysis error: " + data.error, "warning");
                } else {
                    const contextText = data.context || "[No context returned]";
                    const risk = (data.risk_level || "").toLowerCase();
                    let logType = "info";
                    if (risk.includes("high")) logType = "warning";
                    if (risk.includes("imminent") || risk.includes("emergency")) logType = "warning";

                    addLog(getCurrentTime(), contextText, logType);
                    console.debug("Analysis result:", contextText, "risk:", data.risk_level);
                }
            })
            .catch((err) => {
                console.error("Error calling /process_image:", err);
                addLog(getCurrentTime(), "Failed to contact analysis server.", "warning");
            });
    } catch (err) {
        console.error("captureAndAnalyzeOnce error:", err);
    }
}

// -----------------------
// Socket.IO – Real Printer Data
// -----------------------
let socket = null;

function setupSocketIO() {
    try {
        // If page served from same host:port as Flask-SocketIO, this is enough:
        socket = io();

        socket.on("connect", () => {
            console.log("🔥 Connected to Socket.IO server.");
        });

        socket.on("disconnect", () => {
            console.log("⚠️ Disconnected from Socket.IO server.");
        });

        // Printer info from backend – single source of truth!
        socket.on("printer_update", (data) => {
            if (!data || typeof data !== "object") return;
        
            console.log("📡 printer_update:", data);
        
        // --- Nozzle / filament temperature with target + color ---
        if (data.nozzle_temp != null) {
            const el = document.getElementById("filament-temp");
            if (el) {
                const current = Number(data.nozzle_temp);
                const target = data.target_nozzle_temp != null
                    ? Number(data.target_nozzle_temp)
                    : null;
            
                if (target != null && !Number.isNaN(target)) {
                    const diff = target - current;
                    const THRESHOLD = 3;
                
                    // SPECIAL CASE: cooling to 0 → only show current + green dot
                    if (target === 0) {
                        el.innerHTML = `${Math.round(current)}°C 
                            <span style="color:#2ecc71; font-weight:bold;">○</span>`;
                    }
                    else if (Math.abs(diff) <= THRESHOLD) {
                        // Within tolerance → only show current temp
                        el.textContent = `${Math.round(current)}°C`;
                    }
                    else if (diff > 0) {
                        // Heating
                        el.innerHTML = `${Math.round(current)}°C 
                            <span style="color:#e74c3c; font-weight:bold;">↑</span> 
                            <span style="color:#e74c3c; font-weight:bold;">${Math.round(target)}°C</span>`;
                    }
                    else {
                        // Cooling (non-zero target)
                        el.innerHTML = `${Math.round(current)}°C 
                            <span style="color:#6da2f7; font-weight:bold;">↓</span> 
                            <span style="color:#6da2f7; font-weight:bold;">${Math.round(target)}°C</span>`;
                    }
                } else {
                    el.textContent = `${Math.round(current)}°C`;
                }
            }
        }

        // --- Bed temperature with target + color ---
        if (data.bed_temp != null) {
            const el = document.getElementById("bed-temp");
            if (el) {
                const current = Number(data.bed_temp);
                const target = data.target_bed_temp != null
                    ? Number(data.target_bed_temp)
                    : null;
            
                if (target != null && !Number.isNaN(target)) {
                    const diff = target - current;
                    const THRESHOLD = 5;
                
                    // SPECIAL CASE: target = 0 → just show current + green dot
                    if (target === 0) {
                        el.innerHTML = `${Math.round(current)}°C 
                            <span style="color:#2ecc71; font-weight:bold;">○</span>`;
                    }
                    else if (Math.abs(diff) <= THRESHOLD) {
                        el.textContent = `${Math.round(current)}°C`;
                    }
                    else if (diff > 0) {
                        el.innerHTML = `${Math.round(current)}°C 
                            <span style="color:#e74c3c; font-weight:bold;">↑</span> 
                            <span style="color:#e74c3c; font-weight:bold;">${Math.round(target)}°C</span>`;
                    }
                    else {
                        el.innerHTML = `${Math.round(current)}°C 
                            <span style="color:#6da2f7; font-weight:bold;">↓</span> 
                            <span style="color:#6da2f7; font-weight:bold;">${Math.round(target)}°C</span>`;
                    }
                } else {
                    el.textContent = `${Math.round(current)}°C`;
                }
            }
        }
        
            const layerEl = document.getElementById("current-layer");
            const timeEl  = document.getElementById("time-remaining");
            const barEl   = document.getElementById("progress-fill");
            const pctEl   = document.getElementById("progress-percentage");
        
            // 🔍 Detect if a job looks active WITHOUT trusting `printing`
            const hasLayer   = data.layer != null && Number(data.layer) > 0;
            const hasTimeRem = data.time_remaining != null && Number(data.time_remaining) > 0;
            const hasFile    = data.file && String(data.file).trim() !== "";
        
            const jobActive = hasLayer || hasTimeRem || hasFile;
        
            // --- Layer ---
            if (layerEl) {
                if (jobActive && data.layer != null) {
                    layerEl.textContent = String(data.layer);
                } else {
                    layerEl.textContent = "-";
                }
            }
        
            // --- Time remaining (seconds -> h/m) ---
            if (timeEl) {
                if (jobActive && data.time_remaining != null) {
                    const sec = Number(data.time_remaining) || 0;
                    const minutes = Math.floor(sec / 60);
                    const hours = Math.floor(minutes / 60);
                    const remMin = minutes % 60;
                    if (hours > 0) {
                        timeEl.textContent = `${hours}h ${remMin}m`;
                    } else {
                        timeEl.textContent = `${remMin}m`;
                    }
                } else {
                    timeEl.textContent = "-";
                }
            }
        
            // --- Progress ---
            if (barEl && pctEl) {
                let progress = null;
            
                // Prefer server-calculated progress if present
                if (data.progress != null) {
                    progress = Number(data.progress);
                } else if (data.time_elapsed != null && data.time_remaining != null) {
                    // Fallback: compute here
                    const tElapsed = Number(data.time_elapsed) || 0;
                    const tLeft    = Number(data.time_remaining) || 0;
                    const total    = tElapsed + tLeft;
                    if (total > 0) {
                        progress = (tElapsed / total) * 100;
                    }
                }
            
                if (jobActive && progress != null && !Number.isNaN(progress)) {
                    const p = Math.max(0, Math.min(100, Math.round(progress)));
                    barEl.style.width = p + "%";
                    pctEl.textContent = p + "%";
                } else {
                    barEl.style.width = "0%";
                    pctEl.textContent = "-";
                }
            }
            
            // --- Time Elapsed (show hours, minutes, seconds) ---
            if (data.time_elapsed != null) {
                const t = Number(data.time_elapsed) || 0;
            
                const hours = Math.floor(t / 3600);
                const minutes = Math.floor((t % 3600) / 60);
                const seconds = Math.floor(t % 60);
            
                const el = document.getElementById("time-elapsed");
            
                if (hours > 0) {
                    el.textContent = `${hours}h ${minutes}m ${seconds}s`;
                } else if (minutes > 0) {
                    el.textContent = `${minutes}m ${seconds}s`;
                } else {
                    el.textContent = `${seconds}s`;
                }
            } else {
                document.getElementById("time-elapsed").textContent = "--";
            }
            // --- Current file name (left of time elapsed) ---
            const fileEl = document.getElementById("current-file");
            if (fileEl) {
                if (jobActive && data.file) {
                    // Get just the file name, not the full path
                    let raw = String(data.file);
                    let name = raw.split(/[\\/]/).pop();         // handles / and \
                
                    // Optional: strip extension like .gcode, .gc, etc.
                    name = name.replace(/\.[^/.]+$/, "");
                
                    fileEl.textContent = name;
                } else {
                    fileEl.textContent = "No file";
                }
            }

        });




        // When backend says "analyze_image" (e.g., new layer), run one-shot capture+analyze
        socket.on("analyze_image", (data) => {
            console.log("🧪 analyze_image event from backend:", data);
            captureAndAnalyzeOnce();
        });
    } catch (err) {
        console.error("Socket.IO setup failed:", err);
    }
}

// -----------------------
// Button Handlers
// -----------------------
function setupButtons() {
    if (!detectButton || !emergencyButton) return;

    // Toggle continuous detection (every DETECTION_INTERVAL_MS)
    detectButton.addEventListener("click", () => {
        isDetecting = !isDetecting;

        if (isDetecting) {
            detectButton.classList.add("active");
            detectButton.textContent = "Detecting...";
            if (statusIndicator) statusIndicator.classList.add("active");
            addLog(getCurrentTime(), "Continuous detection started.", "info");

            // Start periodic capture+analyze
            detectionInterval = setInterval(
                captureAndAnalyzeOnce,
                DETECTION_INTERVAL_MS
            );
        } else {
            detectButton.classList.remove("active");
            detectButton.textContent = "Detect Errors";
            if (statusIndicator) statusIndicator.classList.remove("active");
            addLog(getCurrentTime(), "Continuous detection stopped.", "info");

            if (detectionInterval) {
                clearInterval(detectionInterval);
                detectionInterval = null;
            }
        }
    });

    emergencyButton.addEventListener("click", () => {
        if (!confirm("Are you sure you want to EMERGENCY STOP the print?")) return;

        isDetecting = false;
        if (detectionInterval) {
            clearInterval(detectionInterval);
            detectionInterval = null;
        }
        detectButton.classList.remove("active");
        detectButton.textContent = "Detect Errors";
        if (statusIndicator) statusIndicator.classList.remove("active");

        addLog(getCurrentTime(), "EMERGENCY STOP ACTIVATED", "warning");
        alert("Emergency stop activated! (Hook backend here if you wire G-code/Pause)");
    });
}

// -----------------------
// Webcam
// -----------------------
function setupWebcam() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        console.warn("getUserMedia not supported in this browser.");
        addLog(getCurrentTime(), "Webcam not supported in this browser.", "warning");
        return;
    }

    navigator.mediaDevices
        .getUserMedia({ video: true })
        .then((stream) => {
            if (video) {
                video.srcObject = stream;
            }
        })
        .catch((err) => {
            console.error("Error accessing webcam:", err);
            addLog(getCurrentTime(), "Error: Could not access webcam.", "warning");
        });
}

// -----------------------
// Initialization
// -----------------------
function attachEventHandlersAndStart() {
    // Grab DOM elements
    video = document.getElementById("camera-feed");
    detectButton = document.getElementById("detect-button");
    emergencyButton = document.getElementById("emergency-button");
    statusIndicator = document.getElementById("status-indicator");
    detectionLog = document.getElementById("detection-log");

    // Setup webcam
    setupWebcam();

    // Setup buttons
    setupButtons();

    // Setup Socket.IO listeners
    setupSocketIO();

    // Optionally add initial demo logs
    addLog(getCurrentTime(), "Dashboard ready.", "info");
}

// Run init after DOM ready
if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", attachEventHandlersAndStart);
} else {
    attachEventHandlersAndStart();
}
