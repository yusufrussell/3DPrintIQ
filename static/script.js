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
            
            // Filament temp
            if (data.nozzle_temp != null) {
                document.getElementById("filament-temp").textContent =
                    `${Math.round(data.nozzle_temp)}°C`;
            }
        
            // Bed temp
            if (data.bed_temp != null) {
                document.getElementById("bed-temp").textContent =
                    `${Math.round(data.bed_temp)}°C`;
            }
        
            // Current layer
            if (data.layer != null) {
                document.getElementById("current-layer").textContent = data.layer;
            }
        
            // Time remaining
            if (data.time_remaining != null) {
                const minutes = Math.floor(data.time_remaining / 60);
                document.getElementById("time-remaining").textContent =
                    `${minutes}m`;
            }
        
            // Progress
            if (data.printing) {
                const pct = Math.round(data.flow || 0);
                document.getElementById("progress-fill").style.width = pct + "%";
                document.getElementById("progress-percentage").textContent = pct + "%";
            } else {
                // Not printing → disable UI
                document.getElementById("progress-fill").style.width = "0%";
                document.getElementById("progress-percentage").textContent = "-";
                document.getElementById("current-layer").textContent = "-";
                document.getElementById("time-remaining").textContent = "-";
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
