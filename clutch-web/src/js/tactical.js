import { showToast } from "./ui_utils";
import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";
import db from "./database";
import { getTeamItems, getActiveTeamId } from "./teamManager";

let isDrawing = false;
let startX = 0;
let startY = 0;
let lastX = 0;
let lastY = 0;
let drawType = "dribble";
let tacticalDrawings = [];
let selectedObject = null;
let selectedHandle = null;
let selectedDraggableId = null;
let dragStartX, dragStartY;
let currentCourtTheme = "wood"; // 'wood' veya 'white'
let currentCourtType = "full-horizontal";
let pendingTextMode = false;
let pendingStartAnchor = null;

// ─── Touch/Mouse coordinate helper ──────────────────────────────────
function getEventPos(e, canvas) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;

  if (e.touches && e.touches.length > 0) {
    return {
      x: (e.touches[0].clientX - rect.left) * scaleX,
      y: (e.touches[0].clientY - rect.top) * scaleY,
    };
  } else if (e.changedTouches && e.changedTouches.length > 0) {
    return {
      x: (e.changedTouches[0].clientX - rect.left) * scaleX,
      y: (e.changedTouches[0].clientY - rect.top) * scaleY,
    };
  }
  return {
    x: e.offsetX * scaleX,
    y: e.offsetY * scaleY,
  };
}

export function initTacticalBoard(canvas, draggablesContainer, boardWrapper) {
  const ctx = canvas.getContext("2d");
  const courtBg = document.getElementById("courtBackground");
  const courtLogo = ensureCourtLogoLayer(boardWrapper);

  canvas.dataset.courtType = currentCourtType;

  function applyBoardBounds(type = currentCourtType) {
    if (!boardWrapper) return;
    if (type === "full-horizontal") {
      boardWrapper.style.maxWidth = "1160px";
    } else {
      boardWrapper.style.maxWidth = "680px";
    }
  }

  // ── Court Background Image update ──
  function applyCourtVisuals() {
    if (courtBg) {
      courtBg.src = getCourtSVG(currentCourtType, currentCourtTheme);
    }
    updateCourtLogoLayer(courtLogo, currentCourtType);
  }

  // ── Canvas resizing with aspect ratio constraints ──
  function resizeCanvas() {
    const wrapper = canvas.parentElement;
    if (!wrapper) return;
    const w = wrapper.clientWidth;

    let aspect = 16 / 9;
    const courtType = canvas.dataset.courtType || "full-horizontal";
    if (courtType === "full-vertical") {
      aspect = 9 / 16;
    } else if (courtType.startsWith("half-")) {
      aspect = 1.0;
    }

    const h = Math.round(w / aspect);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      wrapper.style.height = h + "px";
    }
    updateCourtLogoLayer(courtLogo, currentCourtType);
    renderTacticalCanvas();
  }

  // Initialize dimensions
  applyBoardBounds(currentCourtType);
  setTimeout(() => {
    applyCourtVisuals();
    resizeCanvas();
  }, 50);
  requestAnimationFrame(() => {
    applyBoardBounds(currentCourtType);
    resizeCanvas();
    requestAnimationFrame(resizeCanvas);
  });
  window.addEventListener("resize", resizeCanvas);

  function renderTacticalCanvas() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    tacticalDrawings.forEach((draw) => {
      resolveDrawingAnchors(draw, canvas);
      const isSelected = selectedObject === draw;
      drawBasketballLine(ctx, draw, isSelected);
    });

    if (selectedObject) {
      resolveDrawingAnchors(selectedObject, canvas);
      drawHandles(ctx, selectedObject);
    }
  }

  function updateSelectedDraggableStyles() {
    draggablesContainer
      .querySelectorAll(".draggable-piece, .tactical-text-piece")
      .forEach((el) => {
        el.classList.toggle(
          "selected-draggable",
          el.dataset.id === selectedDraggableId,
        );
      });
  }

  function selectDraggable(el) {
    selectedDraggableId = el?.dataset?.id || null;
    selectedObject = null;
    selectedHandle = null;
    renderTacticalCanvas();
    updateSelectedDraggableStyles();
  }

  function clearDraggableSelection() {
    selectedDraggableId = null;
    updateSelectedDraggableStyles();
  }

  function deleteSelectedBoardItem() {
    if (selectedDraggableId) {
      const el = draggablesContainer.querySelector(
        `[data-id="${CSS.escape(selectedDraggableId)}"]`,
      );
      tacticalDrawings = tacticalDrawings.filter(
        (d) => d.id !== selectedDraggableId,
      );
      if (el) el.remove();
      selectedDraggableId = null;
      showToast("Araç silindi.");
      return true;
    }

    if (selectedObject) {
      tacticalDrawings = tacticalDrawings.filter((o) => o !== selectedObject);
      selectedObject = null;
      selectedHandle = null;
      renderTacticalCanvas();
      showToast("Çizim silindi.");
      return true;
    }

    return false;
  }

  function drawHandles(ctx, obj) {
    const points = [];
    if (obj.x1 !== undefined) points.push({ x: obj.x1, y: obj.y1, type: "p1" });
    if (obj.x2 !== undefined) points.push({ x: obj.x2, y: obj.y2, type: "p2" });
    if (obj.cpx !== undefined)
      points.push({ x: obj.cpx, y: obj.cpy, type: "cp" });

    points.forEach((p) => {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.type === "cp" ? 7 : 9, 0, Math.PI * 2);
      ctx.fillStyle = p.type === "cp" ? "#f1c40f" : "#fff";
      ctx.fill();
      ctx.strokeStyle = "#000";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    });
  }

  // ── Pointer down drawing logic ─────────────────────────────────────
  function onPointerDown(e) {
    if (e.type === "touchstart") e.preventDefault();
    const { x, y } = getEventPos(e, canvas);

    if (drawType === "text") {
      clearDraggableSelection();
      selectedObject = null;
      isDrawing = false;
      addTextPiece("", x, y, true);
      drawType = "select";
      pendingTextMode = false;
      document
        .querySelectorAll(".tool-btn")
        .forEach((b) => b.classList.remove("active-tool"));
      canvas.style.cursor = "default";
      renderTacticalCanvas();
      return;
    }

    selectedHandle = getHandleAt(x, y);
    if (selectedHandle) {
      isDrawing = true;
      canvas.style.cursor = "crosshair";
      return;
    }

    const obj = getObjectAt(x, y);
    if (obj) {
      clearDraggableSelection();
      selectedObject = obj;
      isDrawing = true;
      dragStartX = x;
      dragStartY = y;
      canvas.style.cursor = "grabbing";
      renderTacticalCanvas();
      return;
    }

    if (drawType !== "select") {
      clearDraggableSelection();
      selectedObject = null;
      isDrawing = true;
      const isShape =
        drawType === "drawCircle" ||
        drawType === "drawRect" ||
        drawType === "highlight";
      if (isShape) {
        startX = x;
        startY = y;
        pendingStartAnchor = null;
      } else if (drawType === "shot") {
        startX = x;
        startY = y;
        pendingStartAnchor = null;
      } else {
        const snap = getSnappedPoint(x, y);
        startX = snap.x;
        startY = snap.y;
        pendingStartAnchor = snap.anchor || null;
      }
      lastX = x;
      lastY = y;
    } else {
      clearDraggableSelection();
      selectedObject = null;
      renderTacticalCanvas();
    }
  }

  function onPointerMove(e) {
    if (e.type === "touchmove") e.preventDefault();
    const { x, y } = getEventPos(e, canvas);

    if (!isDrawing) {
      if (getHandleAt(x, y)) canvas.style.cursor = "pointer";
      else if (getObjectAt(x, y)) canvas.style.cursor = "grab";
      else if (drawType === "text") canvas.style.cursor = "text";
      else if (drawType !== "select") canvas.style.cursor = "crosshair";
      else canvas.style.cursor = "default";
      return;
    }

    if (selectedHandle) {
      const { obj, type } = selectedHandle;
      if (type === "p1") {
        obj.x1 = x;
        obj.y1 = y;
        delete obj.startAnchor;
      } else if (type === "p2") {
        obj.x2 = x;
        obj.y2 = y;
        delete obj.endAnchor;
      } else if (type === "cp") {
        obj.cpx = x;
        obj.cpy = y;
      }
      renderTacticalCanvas();
      return;
    }

    if (selectedObject && dragStartX !== undefined) {
      delete selectedObject.startAnchor;
      delete selectedObject.endAnchor;
      const dx = x - dragStartX;
      const dy = y - dragStartY;
      selectedObject.x1 += dx;
      selectedObject.y1 += dy;
      selectedObject.x2 += dx;
      selectedObject.y2 += dy;
      if (selectedObject.cpx !== undefined) {
        selectedObject.cpx += dx;
        selectedObject.cpy += dy;
      }
      dragStartX = x;
      dragStartY = y;
      renderTacticalCanvas();
      return;
    }

    if (drawType === "select") return;

    renderTacticalCanvas();
    const isShape =
      drawType === "drawCircle" ||
      drawType === "drawRect" ||
      drawType === "highlight";
    if (isShape) {
      drawBasketballLine(ctx, {
        type: drawType,
        x1: startX,
        y1: startY,
        x2: x,
        y2: y,
      });
    } else if (drawType === "shot") {
      const snap = getHoopSnappedPoint(x, y, canvas);
      const midX = (startX + snap.x) / 2;
      const midY = (startY + snap.y) / 2;
      drawBasketballLine(ctx, {
        type: drawType,
        x1: startX,
        y1: startY,
        x2: snap.x,
        y2: snap.y,
        cpx: midX,
        cpy: midY,
      });
    } else {
      const snap = getSnappedPoint(x, y);
      const midX = (startX + snap.x) / 2;
      const midY = (startY + snap.y) / 2;
      drawBasketballLine(ctx, {
        type: drawType,
        x1: startX,
        y1: startY,
        x2: snap.x,
        y2: snap.y,
        cpx: midX,
        cpy: midY,
      });
    }
  }

  function onPointerUp(e) {
    if (!isDrawing) return;
    isDrawing = false;
    const { x, y } = getEventPos(e, canvas);

    if (selectedHandle || (selectedObject && dragStartX !== undefined)) {
      selectedHandle = null;
      dragStartX = undefined;
      if (selectedObject) canvas.style.cursor = "grab";
      return;
    }

    if (drawType === "select") return;

    const isShape =
      drawType === "drawCircle" ||
      drawType === "drawRect" ||
      drawType === "highlight";
    let endX = x,
      endY = y;
    let startAnchor = pendingStartAnchor;
    let endAnchor = null;
    if (!isShape) {
      const snap =
        drawType === "shot"
          ? getHoopSnappedPoint(x, y, canvas)
          : getSnappedPoint(x, y);
      endX = snap.x;
      endY = snap.y;
      endAnchor = snap.anchor || null;
    }

    if (Math.hypot(endX - startX, endY - startY) > 5 || isShape) {
      const newObj = {
        type: drawType,
        x1: startX,
        y1: startY,
        x2: endX,
        y2: endY,
      };

      if (
        [
          "run",
          "pass",
          "dribble",
          "screen",
          "highlight",
          "handoff",
          "shot",
        ].includes(drawType)
      ) {
        newObj.cpx = (startX + endX) / 2;
        newObj.cpy = (startY + endY) / 2;
      }

      if (startAnchor) newObj.startAnchor = startAnchor;
      if (endAnchor) newObj.endAnchor = endAnchor;

      tacticalDrawings.push(newObj);
      clearDraggableSelection();
      selectedObject = newObj;
    }
    selectedHandle = null;
    pendingStartAnchor = null;
    renderTacticalCanvas();
  }

  // Canvas listeners
  canvas.addEventListener("mousedown", onPointerDown);
  canvas.addEventListener("mousemove", onPointerMove);
  canvas.addEventListener("mouseup", onPointerUp);
  canvas.addEventListener("touchstart", onPointerDown, { passive: false });
  canvas.addEventListener("touchmove", onPointerMove, { passive: false });
  canvas.addEventListener("touchend", onPointerUp, { passive: false });

  canvas.addEventListener("contextmenu", (e) => {
    if (drawType === "select") {
      e.preventDefault();
      const { x, y } = getEventPos(e, canvas);
      const obj = getObjectAt(x, y);
      if (obj) {
        tacticalDrawings = tacticalDrawings.filter((o) => o !== obj);
        if (selectedObject === obj) selectedObject = null;
        renderTacticalCanvas();
        showToast("Çizim silindi.");
      }
    }
  });

  // ── Draggable logic for player pieces and text ───────────────────
  document.addEventListener("keydown", (e) => {
    const activeEl = document.activeElement;
    const isTyping =
      activeEl &&
      (["INPUT", "TEXTAREA", "SELECT"].includes(activeEl.tagName) ||
        activeEl.isContentEditable);
    if (isTyping) return;

    if (e.key === "Delete" || e.key === "Backspace") {
      if (deleteSelectedBoardItem()) {
        e.preventDefault();
      }
    }
  });

  function makeDraggable(piece) {
    // Rotation handle
    const rotateHandle = document.createElement("div");
    rotateHandle.className = "rotate-handle";
    piece.appendChild(rotateHandle);

    let isRotating = false;
    let currentRotation = 0;

    // Read current transform rotation
    const match = piece.style.transform.match(/rotate\((.+?)deg\)/);
    if (match) currentRotation = parseFloat(match[1]);

    piece.addEventListener("mousedown", function (e) {
      e.stopPropagation();
      e.preventDefault(); // Crucial on PC to disable text selection and outline ghosting
      selectDraggable(piece);

      if (e.target.classList.contains("rotate-handle")) {
        isRotating = true;
        const rect = piece.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;

        function onRotateMove(moveEvent) {
          const angle = Math.atan2(
            moveEvent.pageY - centerY,
            moveEvent.pageX - centerX,
          );
          currentRotation = angle * (180 / Math.PI) + 90;
          piece.style.transform = `translate(-50%, -50%) rotate(${currentRotation}deg)`;
        }

        document.addEventListener("mousemove", onRotateMove);
        document.addEventListener(
          "mouseup",
          () => {
            document.removeEventListener("mousemove", onRotateMove);
            const id = piece.dataset.id;
            const pieceData = tacticalDrawings.find((d) => d.id === id);
            if (pieceData) pieceData.rotation = currentRotation;
          },
          { once: true },
        );
        return;
      }

      // Standard drag action
      const rect = piece.getBoundingClientRect();
      let shiftX = e.clientX - rect.left;
      let shiftY = e.clientY - rect.top;

      function moveAt(pageX, pageY) {
        const boardRect = boardWrapper.getBoundingClientRect();
        let newLeft = pageX - boardRect.left - shiftX + rect.width / 2;
        let newTop = pageY - boardRect.top - shiftY + rect.height / 2;

        // Restrict within board bounds
        if (newLeft < 0) newLeft = 0;
        if (newLeft > boardRect.width) newLeft = boardRect.width;
        if (newTop < 0) newTop = 0;
        if (newTop > boardRect.height) newTop = boardRect.height;

        piece.style.left = newLeft + "px";
        piece.style.top = newTop + "px";

        // Update in drawings state list
        const id = piece.dataset.id;
        const pieceData = tacticalDrawings.find((d) => d.id === id);
        if (pieceData) {
          pieceData.x = newLeft;
          pieceData.y = newTop;
        }
        renderTacticalCanvas();
      }

      function onMouseMove(event) {
        moveAt(event.pageX, event.pageY);
      }
      function onTouchMove(event) {
        if (event.touches && event.touches[0]) {
          event.preventDefault();
          moveAt(event.touches[0].pageX, event.touches[0].pageY);
        }
      }
      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("touchmove", onTouchMove, { passive: false });
      document.addEventListener(
        "mouseup",
        function () {
          document.removeEventListener("mousemove", onMouseMove);
          document.removeEventListener("touchmove", onTouchMove);
        },
        { once: true },
      );
    });

    piece.addEventListener("contextmenu", function (e) {
      e.preventDefault();
      e.stopPropagation();
      const id = piece.dataset.id;
      tacticalDrawings = tacticalDrawings.filter((d) => d.id !== id);
      if (selectedDraggableId === id) selectedDraggableId = null;
      piece.remove();
      showToast("Oyuncu silindi.");
    });
  }

  const addPiece = (text, type, x, y) => {
    const id =
      "piece_" + Date.now() + "_" + Math.random().toString(36).substr(2, 5);
    const el = document.createElement("div");
    el.className = `draggable-piece piece-${type}`;
    el.innerText = text;
    el.dataset.id = id;

    // Position coordinates (fallback to middle)
    const cx = x !== undefined ? x : Math.round(canvas.width / 2);
    const cy = y !== undefined ? y : Math.round(canvas.height / 2);
    el.style.left = cx + "px";
    el.style.top = cy + "px";

    makeDraggable(el);
    draggablesContainer.appendChild(el);

    tacticalDrawings.push({
      id,
      type: "piece",
      pieceType: type,
      text,
      x: cx,
      y: cy,
      rotation: 0,
    });
    selectDraggable(el);
    return el;
  };

  const addTextPiece = (textVal, x, y, startEditing = false) => {
    const text = textVal !== undefined ? textVal : "";
    if (!text && !startEditing) {
      pendingTextMode = true;
      drawType = "text";
      document
        .querySelectorAll(".tool-btn")
        .forEach((b) => b.classList.remove("active-tool"));
      canvas.style.cursor = "text";
      showToast(
        "Metin aracı aktif. Yazıyı eklemek istediğiniz saha noktasına tıklayın.",
      );
      return;
    }

    const id =
      "text_" + Date.now() + "_" + Math.random().toString(36).substr(2, 5);
    const el = document.createElement("div");
    el.className = "tactical-text-piece";
    el.dataset.id = id;
    el.style.cssText =
      'pointer-events:auto; background:rgba(0,0,0,0.78); color:#fff; border:1px dashed rgba(255,255,255,0.6); border-radius:6px; padding:6px 12px; font-size:15px; font-weight:800; width:max-content; height:auto; min-width:60px; min-height:24px; white-space:pre-wrap; box-shadow:0 4px 15px rgba(0,0,0,0.5); resize: both; overflow: hidden; position:absolute; cursor:move; z-index:100; font-family: "Plus Jakarta Sans", Inter, sans-serif;';
    el.innerText = text;

    const cx = x !== undefined ? x : Math.round(canvas.width / 2);
    const cy = y !== undefined ? y : Math.round(canvas.height / 2);
    el.style.left = cx + "px";
    el.style.top = cy + "px";

    const activateEditor = () => {
      el.contentEditable = "true";
      el.style.cursor = "text";
      el.style.border = "1px dashed #ff6b00";
      el.style.userSelect = "auto";
      el.focus();
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    };

    // Double click inline editor
    el.addEventListener("dblclick", (e) => {
      e.stopPropagation();
      activateEditor();
    });

    el.addEventListener("keydown", (e) => {
      if (
        (e.key === "Enter" && (e.ctrlKey || e.metaKey)) ||
        e.key === "Escape"
      ) {
        e.preventDefault();
        el.blur();
      }
    });

    el.addEventListener("blur", (e) => {
      el.contentEditable = "false";
      el.style.cursor = "move";
      el.style.border = "1px dashed rgba(255,255,255,0.6)";

      const data = tacticalDrawings.find((d) => d.id === id);
      if (data) data.text = el.innerText;
      if (!el.innerText.trim()) {
        tacticalDrawings = tacticalDrawings.filter((d) => d.id !== id);
        el.remove();
      }
    });

    el.addEventListener("mousedown", function (e) {
      const rect = el.getBoundingClientRect();
      const isResizing =
        e.clientX > rect.right - 18 && e.clientY > rect.bottom - 18;

      if (el.contentEditable === "true" || isResizing) {
        e.stopPropagation();
        return;
      }

      e.stopPropagation();
      e.preventDefault();
      selectDraggable(el);

      let shiftX = e.clientX - rect.left;
      let shiftY = e.clientY - rect.top;

      function moveAt(pageX, pageY) {
        const boardRect = boardWrapper.getBoundingClientRect();
        let newLeft = pageX - boardRect.left - shiftX;
        let newTop = pageY - boardRect.top - shiftY;

        el.style.left = newLeft + "px";
        el.style.top = newTop + "px";

        const data = tacticalDrawings.find((d) => d.id === id);
        if (data) {
          data.x = newLeft;
          data.y = newTop;
        }
      }

      function onMouseMove(event) {
        moveAt(event.pageX, event.pageY);
      }
      function onTouchMove(event) {
        if (event.touches && event.touches[0]) {
          event.preventDefault();
          moveAt(event.touches[0].pageX, event.touches[0].pageY);
        }
      }
      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("touchmove", onTouchMove, { passive: false });
      document.addEventListener(
        "mouseup",
        function () {
          document.removeEventListener("mousemove", onMouseMove);
          document.removeEventListener("touchmove", onTouchMove);
        },
        { once: true },
      );
    });

    el.addEventListener("contextmenu", function (e) {
      e.preventDefault();
      e.stopPropagation();
      tacticalDrawings = tacticalDrawings.filter((d) => d.id !== id);
      if (selectedDraggableId === id) selectedDraggableId = null;
      el.remove();
      showToast("Metin silindi.");
    });

    draggablesContainer.appendChild(el);
    tacticalDrawings.push({ id, type: "text", text, x: cx, y: cy });
    selectDraggable(el);

    if (startEditing) {
      setTimeout(activateEditor, 30);
    } else if (textVal === undefined) {
      showToast(
        "Metin eklendi. Sürükleyebilir, köşesinden boyutlandırabilir ve çift tıklayarak düzenleyebilirsiniz.",
      );
    }
  };

  const clearBoard = () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    draggablesContainer.innerHTML = "";
    tacticalDrawings = [];
    selectedObject = null;
    selectedHandle = null;
    clearDraggableSelection();
    dragStartX = undefined;
    dragStartY = undefined;
    canvas.style.cursor =
      drawType === "select"
        ? "default"
        : drawType === "text"
          ? "text"
          : "crosshair";
    renderTacticalCanvas();
    showToast("Taktik tahtası temizlendi.");
  };

  // Coordinate conversion mapping from 850x480 grid to active canvas size
  function transformPos(x, y) {
    const bw = 850,
      bh = 480;
    const nx = x / bw,
      ny = y / bh;

    if (currentCourtType === "full-horizontal") {
      return {
        x: Math.round(nx * canvas.width),
        y: Math.round(ny * canvas.height),
      };
    } else if (currentCourtType === "full-vertical") {
      return {
        x: Math.round(ny * canvas.width),
        y: Math.round(nx * canvas.height),
      };
    } else if (currentCourtType === "half-left") {
      return {
        x: Math.round(nx * canvas.width * 0.95),
        y: Math.round(ny * canvas.height),
      };
    } else if (currentCourtType === "half-right") {
      return {
        x: Math.round(canvas.width - nx * canvas.width * 0.95),
        y: Math.round(ny * canvas.height),
      };
    } else if (currentCourtType === "half-top") {
      return {
        x: Math.round(ny * canvas.width),
        y: Math.round(nx * canvas.height * 0.95),
      };
    } else if (currentCourtType === "half-bottom") {
      return {
        x: Math.round(ny * canvas.width),
        y: Math.round(canvas.height - nx * canvas.height * 0.95),
      };
    }
    return { x, y };
  }

  const applyFormation = (type) => {
    // Clear previous elements
    draggablesContainer.innerHTML = "";
    tacticalDrawings = [];
    selectedObject = null;
    selectedHandle = null;
    clearDraggableSelection();
    dragStartX = undefined;
    dragStartY = undefined;

    const formations = {
      "5out": [
        { x: 400, y: 240, r: "1" },
        { x: 250, y: 50, r: "2" },
        { x: 250, y: 430, r: "3" },
        { x: 80, y: 120, r: "4" },
        { x: 80, y: 360, r: "5" },
      ],
      "4out1in": [
        { x: 400, y: 240, r: "1" },
        { x: 250, y: 50, r: "2" },
        { x: 250, y: 430, r: "3" },
        { x: 120, y: 120, r: "4" },
        { x: 180, y: 240, r: "5" },
      ],
      "3out2in": [
        { x: 400, y: 240, r: "1" },
        { x: 250, y: 80, r: "2" },
        { x: 250, y: 400, r: "3" },
        { x: 120, y: 160, r: "4" },
        { x: 120, y: 320, r: "5" },
      ],
      horn: [
        { x: 380, y: 240, r: "1" },
        { x: 120, y: 50, r: "2" },
        { x: 120, y: 430, r: "3" },
        { x: 260, y: 160, r: "4" },
        { x: 260, y: 320, r: "5" },
      ],
      box: [
        { x: 380, y: 240, r: "1" },
        { x: 150, y: 160, r: "2" },
        { x: 150, y: 320, r: "3" },
        { x: 260, y: 160, r: "4" },
        { x: 260, y: 320, r: "5" },
      ],
      high14: [
        { x: 400, y: 240, r: "1" },
        { x: 260, y: 50, r: "2" },
        { x: 260, y: 430, r: "3" },
        { x: 260, y: 160, r: "4" },
        { x: 260, y: 320, r: "5" },
      ],
      stack: [
        { x: 400, y: 240, r: "1" },
        { x: 200, y: 200, r: "2" },
        { x: 200, y: 280, r: "3" },
        { x: 100, y: 200, r: "4" },
        { x: 100, y: 280, r: "5" },
      ],
      flex: [
        { x: 380, y: 240, r: "1" },
        { x: 260, y: 100, r: "2" },
        { x: 80, y: 100, r: "3" },
        { x: 80, y: 380, r: "4" },
        { x: 260, y: 380, r: "5" },
      ],
      triangle: [
        { x: 380, y: 240, r: "1" },
        { x: 200, y: 120, r: "2" },
        { x: 200, y: 360, r: "3" },
        { x: 100, y: 240, r: "4" },
        { x: 280, y: 60, r: "5" },
      ],
      princeton: [
        { x: 400, y: 240, r: "1" },
        { x: 280, y: 80, r: "2" },
        { x: 280, y: 400, r: "3" },
        { x: 150, y: 160, r: "4" },
        { x: 150, y: 320, r: "5" },
      ],
      zone23: [
        { x: 280, y: 160, r: "X1", t: "defense" },
        { x: 280, y: 320, r: "X2", t: "defense" },
        { x: 120, y: 100, r: "X3", t: "defense" },
        { x: 120, y: 380, r: "X4", t: "defense" },
        { x: 150, y: 240, r: "X5", t: "defense" },
      ],
      zone32: [
        { x: 280, y: 240, r: "X1", t: "defense" },
        { x: 260, y: 120, r: "X2", t: "defense" },
        { x: 260, y: 360, r: "X3", t: "defense" },
        { x: 120, y: 160, r: "X4", t: "defense" },
        { x: 120, y: 320, r: "X5", t: "defense" },
      ],
      zone131: [
        { x: 340, y: 240, r: "X1", t: "defense" },
        { x: 240, y: 100, r: "X2", t: "defense" },
        { x: 240, y: 240, r: "X3", t: "defense" },
        { x: 240, y: 380, r: "X4", t: "defense" },
        { x: 100, y: 240, r: "X5", t: "defense" },
      ],
      zone22_1: [
        { x: 600, y: 170, r: "X1", t: "defense" },
        { x: 600, y: 310, r: "X2", t: "defense" },
        { x: 400, y: 140, r: "X3", t: "defense" },
        { x: 400, y: 340, r: "X4", t: "defense" },
        { x: 200, y: 240, r: "X5", t: "defense" },
      ],
      manToMan: [
        { x: 360, y: 240, r: "X1", t: "defense" },
        { x: 220, y: 100, r: "X2", t: "defense" },
        { x: 220, y: 380, r: "X3", t: "defense" },
        { x: 140, y: 160, r: "X4", t: "defense" },
        { x: 140, y: 320, r: "X5", t: "defense" },
      ],
      matchup: [
        { x: 300, y: 240, r: "X1", t: "defense" },
        { x: 250, y: 120, r: "X2", t: "defense" },
        { x: 250, y: 360, r: "X3", t: "defense" },
        { x: 130, y: 180, r: "X4", t: "defense" },
        { x: 130, y: 300, r: "X5", t: "defense" },
      ],
      boxAndOne: [
        { x: 340, y: 240, r: "X1", t: "defense" },
        { x: 200, y: 160, r: "X2", t: "defense" },
        { x: 200, y: 320, r: "X3", t: "defense" },
        { x: 100, y: 160, r: "X4", t: "defense" },
        { x: 100, y: 320, r: "X5", t: "defense" },
      ],
      diamondPress: [
        { x: 650, y: 240, r: "X1", t: "defense" },
        { x: 500, y: 140, r: "X2", t: "defense" },
        { x: 500, y: 340, r: "X3", t: "defense" },
        { x: 300, y: 240, r: "X4", t: "defense" },
        { x: 150, y: 240, r: "X5", t: "defense" },
      ],
    };

    if (formations[type]) {
      formations[type].forEach((pos) => {
        const tp = transformPos(pos.x, pos.y);
        addPiece(pos.r, pos.t || "offense", tp.x, tp.y);
      });
      showToast("Diziliş sahaya uygulandı.");
      renderTacticalCanvas();
    }
  };

  const changeCourtType = (type) => {
    currentCourtType = type;
    canvas.dataset.courtType = type;

    applyBoardBounds(type);

    // Clear layout state
    draggablesContainer.innerHTML = "";
    tacticalDrawings = [];
    selectedObject = null;
    selectedHandle = null;
    clearDraggableSelection();
    dragStartX = undefined;
    dragStartY = undefined;

    resizeCanvas();
    applyCourtVisuals();
    showToast("Saha tipi değiştirildi.");
  };

  const toggleCourtTheme = () => {
    currentCourtTheme = currentCourtTheme === "wood" ? "white" : "wood";
    if (boardWrapper) {
      boardWrapper.style.backgroundColor =
        currentCourtTheme === "white" ? "#e8e8e8" : "#c8894f";
    }
    applyCourtVisuals();
    showToast(
      currentCourtTheme === "white"
        ? "Beyaz saha teması aktif."
        : "Parke saha teması aktif.",
    );
  };

  return {
    setDrawType: (type, btn) => {
      drawType = type;
      pendingTextMode = type === "text";
      document
        .querySelectorAll(".tool-btn")
        .forEach((b) => b.classList.remove("active-tool"));
      if (btn) btn.classList.add("active-tool");
      canvas.style.cursor =
        type === "select" ? "default" : type === "text" ? "text" : "crosshair";
      if (type === "text") {
        showToast(
          "Metin aracı aktif. Yazıyı eklemek istediğiniz saha noktasına tıklayın.",
        );
      }
      if (type !== "select") {
        selectedObject = null;
        clearDraggableSelection();
        renderTacticalCanvas();
      }
    },
    addPiece,
    addTextPiece,
    clearBoard,
    applyFormation,
    changeCourtType,
    toggleCourtTheme,
    render: renderTacticalCanvas,
    resize: resizeCanvas,
    getState: () => {
      tacticalDrawings.forEach((item) => resolveDrawingAnchors(item, canvas));
      return {
        courtType: currentCourtType,
        courtTheme: currentCourtTheme,
        width: canvas.width,
        height: canvas.height,
        drawings: tacticalDrawings.map((item) => ({ ...item })),
      };
    },
  };
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const l2 = Math.hypot(x1 - x2, y1 - y2) ** 2;
  if (l2 === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * (x2 - x1)), py - (y1 + t * (y2 - y1)));
}

function getPointOnBezier(t, p1, cp, p2) {
  const x = (1 - t) ** 2 * p1.x + 2 * (1 - t) * t * cp.x + t ** 2 * p2.x;
  const y = (1 - t) ** 2 * p1.y + 2 * (1 - t) * t * cp.y + t ** 2 * p2.y;
  return { x, y };
}

function getHandleAt(x, y) {
  if (!selectedObject) return null;
  const obj = selectedObject;
  resolveDrawingAnchors(obj);
  const HIT = 18;
  if (Math.hypot(obj.x1 - x, obj.y1 - y) < HIT) return { obj, type: "p1" };
  if (Math.hypot(obj.x2 - x, obj.y2 - y) < HIT) return { obj, type: "p2" };
  if (obj.cpx !== undefined && Math.hypot(obj.cpx - x, obj.cpy - y) < HIT)
    return { obj, type: "cp" };
  return null;
}

function getObjectAt(x, y) {
  for (let i = tacticalDrawings.length - 1; i >= 0; i--) {
    const obj = tacticalDrawings[i];
    if (obj.type === "piece") continue;
    resolveDrawingAnchors(obj);
    if (obj.type === "drawCircle") {
      const dist = Math.hypot(obj.x1 - x, obj.y1 - y);
      const radius = Math.max(
        Math.abs(obj.x2 - obj.x1),
        Math.abs(obj.y2 - obj.y1),
      );
      if (dist <= radius) return obj;
    } else if (obj.type === "drawRect") {
      const minX = Math.min(obj.x1, obj.x2),
        maxX = Math.max(obj.x1, obj.x2);
      const minY = Math.min(obj.y1, obj.y2),
        maxY = Math.max(obj.y1, obj.y2);
      if (x >= minX && x <= maxX && y >= minY && y <= maxY) return obj;
    } else if (obj.cpx !== undefined) {
      for (let t = 0; t <= 1; t += 0.1) {
        const p = getPointOnBezier(
          t,
          { x: obj.x1, y: obj.y1 },
          { x: obj.cpx, y: obj.cpy },
          { x: obj.x2, y: obj.y2 },
        );
        if (Math.hypot(p.x - x, p.y - y) < 18) return obj;
      }
    } else {
      const dist = distToSegment(x, y, obj.x1, obj.y1, obj.x2, obj.y2);
      if (dist < 18) return obj;
    }
  }
  return null;
}

function getSnappedPoint(x, y) {
  const pieces = document.querySelectorAll(".draggable-piece");
  let closestDist = 35;
  let snapX = x,
    snapY = y;
  let anchor = null;
  pieces.forEach((p) => {
    if (!/^[1-5]$/.test((p.innerText || "").trim())) return;
    const px = parseFloat(p.style.left);
    const py = parseFloat(p.style.top);
    if (!Number.isFinite(px) || !Number.isFinite(py)) return;
    const dist = Math.hypot(px - x, py - y);
    if (dist < closestDist) {
      closestDist = dist;
      snapX = px;
      snapY = py;
      anchor = { kind: "piece", id: p.dataset.id };
    }
  });
  return { x: snapX, y: snapY, anchor };
}

function resolveDrawingAnchors(
  obj,
  canvas = document.getElementById("courtCanvas"),
) {
  if (!obj || obj.type === "piece" || obj.type === "text") return obj;

  const start = resolveAnchorPoint(obj.startAnchor, canvas);
  if (start) {
    obj.x1 = start.x;
    obj.y1 = start.y;
  }

  const end = resolveAnchorPoint(obj.endAnchor, canvas);
  if (end) {
    obj.x2 = end.x;
    obj.y2 = end.y;
  }

  return obj;
}

function resolveAnchorPoint(anchor, canvas) {
  if (!anchor) return null;
  if (anchor.kind === "piece") {
    const data = tacticalDrawings.find(
      (item) => item.id === anchor.id && item.type === "piece",
    );
    if (data && Number.isFinite(data.x) && Number.isFinite(data.y))
      return { x: data.x, y: data.y };

    const el = document.querySelector(
      `.draggable-piece[data-id="${CSS.escape(anchor.id)}"]`,
    );
    if (!el) return null;
    const x = parseFloat(el.style.left);
    const y = parseFloat(el.style.top);
    return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
  }

  if (anchor.kind === "hoop" && canvas) {
    const target = getHoopTargets(canvas).find((item) => item.id === anchor.id);
    if (target) return { x: target.x, y: target.y };
  }

  return null;
}

function getHoopSnappedPoint(
  x,
  y,
  canvas = document.getElementById("courtCanvas"),
) {
  const hoops = getHoopTargets(canvas);
  let closest = null;
  let closestDist = 70;

  hoops.forEach((hoop) => {
    const dist = Math.hypot(hoop.x - x, hoop.y - y);
    if (dist < closestDist) {
      closestDist = dist;
      closest = hoop;
    }
  });

  if (!closest) return { x, y, anchor: null };
  return {
    x: closest.x,
    y: closest.y,
    anchor: { kind: "hoop", id: closest.id },
  };
}

function getHoopTargets(canvas = document.getElementById("courtCanvas")) {
  if (!canvas) return [];
  const type =
    canvas.dataset?.courtType || currentCourtType || "full-horizontal";
  const design = getCourtCanvasSize(type);
  const scaleX = canvas.width / design.width;
  const scaleY = canvas.height / design.height;
  const targets = [];

  if (
    type === "full-vertical" ||
    type === "half-top" ||
    type === "half-bottom"
  ) {
    const width = design.width;
    const height = design.height;
    const pad = 8;
    const x0 = pad;
    const y0 = pad;
    const w = width - pad * 2;
    const h = height - pad * 2;
    const courtMetersL = type === "full-vertical" ? 28 : 14;
    const sy = h / courtMetersL;
    const cx = x0 + w / 2;
    const hoopInset = 1.575 * sy;
    const ends =
      type === "half-top"
        ? ["top"]
        : type === "half-bottom"
          ? ["bottom"]
          : ["top", "bottom"];

    ends.forEach((end) => {
      const dir = end === "top" ? 1 : -1;
      const baseline = end === "top" ? y0 : y0 + h;
      targets.push({
        id: `${type}-${end}`,
        x: cx * scaleX,
        y: (baseline + dir * hoopInset) * scaleY,
      });
    });
  } else {
    const width = design.width;
    const height = design.height;
    const pad = 8;
    const x0 = pad;
    const y0 = pad;
    const w = width - pad * 2;
    const h = height - pad * 2;
    const courtMetersL = type === "full-horizontal" ? 28 : 14;
    const sx = w / courtMetersL;
    const cy = y0 + h / 2;
    const hoopInset = 1.575 * sx;
    const ends =
      type === "half-left"
        ? ["left"]
        : type === "half-right"
          ? ["right"]
          : ["left", "right"];

    ends.forEach((end) => {
      const dir = end === "left" ? 1 : -1;
      const baseline = end === "left" ? x0 : x0 + w;
      targets.push({
        id: `${type}-${end}`,
        x: (baseline + dir * hoopInset) * scaleX,
        y: cy * scaleY,
      });
    });
  }

  return targets;
}

function drawArrow(ctx, x, y, angle) {
  const headlen = 14;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(
    x - headlen * Math.cos(angle - Math.PI / 7),
    y - headlen * Math.sin(angle - Math.PI / 7),
  );
  ctx.moveTo(x, y);
  ctx.lineTo(
    x - headlen * Math.cos(angle + Math.PI / 7),
    y - headlen * Math.sin(angle + Math.PI / 7),
  );
  ctx.stroke();
}

function getTacticalInkColor() {
  return currentCourtTheme === "white" ? "#111827" : "#ffffff";
}

function getTacticalMutedInkColor() {
  return currentCourtTheme === "white"
    ? "rgba(17, 24, 39, 0.72)"
    : "rgba(255, 255, 255, 0.82)";
}

function ensureCourtLogoLayer(boardWrapper) {
  if (!boardWrapper) return null;
  let logo = boardWrapper.querySelector("#courtClutchLogo");
  if (!logo) {
    logo = document.createElement("img");
    logo.id = "courtClutchLogo";
    logo.src = "logo.png";
    logo.alt = "Clutch Logo";
    logo.draggable = false;
    logo.setAttribute("aria-hidden", "true");
    boardWrapper.insertBefore(logo, document.getElementById("courtCanvas"));
  }
  return logo;
}

function updateCourtLogoLayer(logo, courtType = currentCourtType) {
  if (!logo) return;
  const placement = getCourtLogoPlacement(courtType);
  logo.style.left = `${placement.x}%`;
  logo.style.top = `${placement.y}%`;
  logo.style.width = `${placement.size}%`;
  logo.style.opacity = placement.opacity;
}

function getCourtLogoPlacement(courtType = currentCourtType) {
  const halfFoulLine = 8 + (5.8 / 14) * (480 - 16);
  const halfFoulPct = (halfFoulLine / 480) * 100;
  const halfFoulReversePct = 100 - halfFoulPct;
  const placements = {
    "full-horizontal": { x: 50, y: 50, size: 10, opacity: 0.25 },
    "full-vertical": { x: 50, y: 50, size: 14, opacity: 0.25 },
    "half-left": { x: halfFoulPct, y: 50, size: 13, opacity: 0.25 },
    "half-right": { x: halfFoulReversePct, y: 50, size: 13, opacity: 0.25 },
    "half-top": { x: 50, y: halfFoulPct, size: 13, opacity: 0.25 },
    "half-bottom": { x: 50, y: halfFoulReversePct, size: 13, opacity: 0.25 },
  };
  return placements[courtType] || placements["full-horizontal"];
}

async function captureTacticalBoardCanvas(wrapper, options = {}) {
  const logo = document.getElementById("courtClutchLogo");
  const oldVisibility = logo?.style.visibility || "";
  if (logo) logo.style.visibility = "hidden";
  try {
    return await html2canvas(wrapper, options);
  } finally {
    if (logo) logo.style.visibility = oldVisibility;
  }
}

function loadTacticalLogoImage() {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = "logo.png";
  });
}

async function stampTacticalLogoOnCanvas(canvas, courtType = currentCourtType) {
  if (!canvas) return canvas;
  const img = await loadTacticalLogoImage();
  if (!img) return canvas;
  const placement = getCourtLogoPlacement(courtType);
  const ctx = canvas.getContext("2d");
  const crop = { x: 69, y: 335, w: 1059, h: 717 };
  const logoW = canvas.width * (placement.size / 100);
  const logoH = logoW * (crop.h / crop.w);
  const x = canvas.width * (placement.x / 100) - logoW / 2;
  const y = canvas.height * (placement.y / 100) - logoH / 2;
  ctx.save();
  ctx.globalAlpha = placement.opacity;
  ctx.shadowColor = "rgba(0, 0, 0, 0.35)";
  ctx.shadowBlur = Math.max(8, canvas.width * 0.008);
  ctx.drawImage(img, crop.x, crop.y, crop.w, crop.h, x, y, logoW, logoH);
  ctx.restore();
  return canvas;
}

function drawBasketballLine(ctx, obj, isSelected = false) {
  const { x1, y1, x2, y2, cpx, cpy, type } = obj;
  if (type === "piece") return;
  const dist = Math.hypot(x2 - x1, y2 - y1);

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (isSelected) {
    ctx.shadowBlur = 10;
    ctx.shadowColor = "rgba(255, 107, 0, 0.8)";
  }

  const hasCP = cpx !== undefined;
  const inkColor = getTacticalInkColor();

  if (type === "pass") {
    ctx.setLineDash([10, 6]);
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    if (hasCP) ctx.quadraticCurveTo(cpx, cpy, x2, y2);
    else ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);
    const arrowAngle = hasCP
      ? Math.atan2(y2 - cpy, x2 - cpx)
      : Math.atan2(y2 - y1, x2 - x1);
    drawArrow(ctx, x2, y2, arrowAngle);
  } else if (type === "dribble") {
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    const steps = Math.max(20, Math.floor(dist / 2));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      let p;
      if (hasCP)
        p = getPointOnBezier(
          t,
          { x: x1, y: y1 },
          { x: cpx, y: cpy },
          { x: x2, y: y2 },
        );
      else p = { x: x1 + (x2 - x1) * t, y: y1 + (y2 - y1) * t };

      const nextT = (i + 1) / steps;
      let nextP;
      if (hasCP)
        nextP = getPointOnBezier(
          nextT,
          { x: x1, y: y1 },
          { x: cpx, y: cpy },
          { x: x2, y: y2 },
        );
      else nextP = { x: x1 + (x2 - x1) * nextT, y: y1 + (y2 - y1) * nextT };

      const segmentAngle = Math.atan2(nextP.y - p.y, nextP.x - p.x);
      const waveOffset = Math.sin(i * 0.8) * 6;
      const wx = p.x + waveOffset * Math.cos(segmentAngle + Math.PI / 2);
      const wy = p.y + waveOffset * Math.sin(segmentAngle + Math.PI / 2);
      if (i === 0) ctx.moveTo(wx, wy);
      else ctx.lineTo(wx, wy);
    }
    ctx.stroke();
    const arrowAngle = hasCP
      ? Math.atan2(y2 - cpy, x2 - cpx)
      : Math.atan2(y2 - y1, x2 - x1);
    drawArrow(ctx, x2, y2, arrowAngle);
  } else if (type === "screen") {
    ctx.strokeStyle = "#c0392b";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    if (hasCP) ctx.quadraticCurveTo(cpx, cpy, x2, y2);
    else ctx.lineTo(x2, y2);
    ctx.stroke();
    const barLen = 14;
    const endAngle = hasCP
      ? Math.atan2(y2 - cpy, x2 - cpx)
      : Math.atan2(y2 - y1, x2 - x1);
    ctx.beginPath();
    ctx.moveTo(
      x2 - barLen * Math.cos(endAngle + Math.PI / 2),
      y2 - barLen * Math.sin(endAngle + Math.PI / 2),
    );
    ctx.lineTo(
      x2 + barLen * Math.cos(endAngle + Math.PI / 2),
      y2 + barLen * Math.sin(endAngle + Math.PI / 2),
    );
    ctx.stroke();
  } else if (type === "run") {
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    if (hasCP) ctx.quadraticCurveTo(cpx, cpy, x2, y2);
    else ctx.lineTo(x2, y2);
    ctx.stroke();
    const arrowAngle = hasCP
      ? Math.atan2(y2 - cpy, x2 - cpx)
      : Math.atan2(y2 - y1, x2 - x1);
    drawArrow(ctx, x2, y2, arrowAngle);
  } else if (type === "handoff") {
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    if (hasCP) ctx.quadraticCurveTo(cpx, cpy, x2, y2);
    else ctx.lineTo(x2, y2);
    ctx.stroke();
    const hAngle = hasCP
      ? Math.atan2(y2 - cpy, x2 - cpx)
      : Math.atan2(y2 - y1, x2 - x1);
    ctx.save();
    ctx.translate(x2, y2);
    ctx.rotate(hAngle);
    ctx.font = "bold 24px Arial";
    ctx.fillStyle = inkColor;
    ctx.fillText("#", -8, 8);
    ctx.restore();
  } else if (type === "shot") {
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    if (hasCP) ctx.quadraticCurveTo(cpx, cpy, x2, y2);
    else ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x2, y2, 8, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(46, 204, 113, 0.8)";
    ctx.fill();
    ctx.stroke();
  } else if (type === "highlight") {
    ctx.strokeStyle =
      currentCourtTheme === "white"
        ? "rgba(255, 107, 0, 0.48)"
        : "rgba(255, 107, 0, 0.35)";
    ctx.lineWidth = 24;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    if (hasCP) ctx.quadraticCurveTo(cpx, cpy, x2, y2);
    else ctx.lineTo(x2, y2);
    ctx.stroke();
  } else if (type === "drawCircle") {
    const radius = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1));
    ctx.strokeStyle = currentCourtTheme === "white" ? "#c2410c" : "#e67e22";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(x1, y1, radius, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(230, 126, 34, 0.12)";
    ctx.fill();
    ctx.stroke();
  } else if (type === "drawRect") {
    ctx.strokeStyle = currentCourtTheme === "white" ? "#6d28d9" : "#9b59b6";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.rect(x1, y1, x2 - x1, y2 - y1);
    ctx.fillStyle = "rgba(155, 89, 182, 0.12)";
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

function getCourtSVG(type, theme) {
  const isWhite = theme === "white";
  const floorBg = isWhite ? "#f8f9fa" : "#1e1c24";
  const plankStroke = isWhite ? "#edf1f4" : "#26242c";
  const lineColor = isWhite ? "#2c3e50" : "#ffffff";
  const rimColor = "#ff4757";
  const keyColor = isWhite
    ? "rgba(52, 152, 219, 0.12)"
    : "rgba(255, 107, 0, 0.08)";
  const borderBg = isWhite ? "#e9ecef" : "#141318";

  const defs = `<defs>
        <pattern id="parquet" width="60" height="15" patternUnits="userSpaceOnUse">
            <rect width="60" height="15" fill="${floorBg}"/>
            <line x1="0" y1="0" x2="60" y2="0" stroke="${plankStroke}" stroke-width="0.5"/>
            <line x1="0" y1="15" x2="60" y2="15" stroke="${plankStroke}" stroke-width="0.5"/>
            <line x1="0" y1="0" x2="0" y2="15" stroke="${plankStroke}" stroke-width="0.5"/>
            <line x1="30" y1="0" x2="30" y2="15" stroke="${plankStroke}" stroke-width="0.5"/>
        </pattern>
    </defs>`;

  const fmt = (value) => Number(value.toFixed(2));
  const encode = (svg) => `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;

  function buildHorizontal({ width, height, full, side }) {
    const pad = 8;
    const x0 = pad,
      y0 = pad,
      w = width - pad * 2,
      h = height - pad * 2;
    const courtMetersL = full ? 28 : 14;
    const courtMetersW = 15;
    const sx = w / courtMetersL;
    const sy = h / courtMetersW;
    const cy = y0 + h / 2;
    const keyLen = 5.8 * sx;
    const keyHalf = (4.9 * sy) / 2;
    const ftR = 1.8 * sy;
    const hoopInset = 1.575 * sx;
    const boardInset = 1.2 * sx;
    const boardHalf = (1.8 * sy) / 2;
    const restrictedR = 1.25 * sy;
    const cornerOffset = 0.9 * sy;
    const threeRx = 6.75 * sx;
    const threeRy = 6.75 * sy;
    const centerR = 1.8 * Math.min(sx, sy);
    const hoopR = 0.225 * Math.min(sx, sy);
    const parts = [];
    const ends = side ? [side] : ["left", "right"];

    parts.push(`<rect width='100%' height='100%' fill='url(#parquet)'/>`);
    parts.push(
      `<rect x='0' y='0' width='${width}' height='${height}' fill='none' stroke='${borderBg}' stroke-width='16'/>`,
    );
    parts.push(`<g stroke='${lineColor}' stroke-width='2.5' fill='none'>`);
    parts.push(
      `<rect x='${x0}' y='${y0}' width='${w}' height='${h}' stroke-width='3'/>`,
    );
    if (full) {
      const cx = x0 + w / 2;
      parts.push(
        `<line x1='${fmt(cx)}' y1='${y0}' x2='${fmt(cx)}' y2='${y0 + h}'/>`,
      );
      parts.push(
        `<circle cx='${fmt(cx)}' cy='${fmt(cy)}' r='${fmt(centerR)}'/>`,
      );
      parts.push(
        `<circle cx='${fmt(cx)}' cy='${fmt(cy)}' r='${fmt(0.6 * Math.min(sx, sy))}'/>`,
      );
    }

    ends.forEach((end) => {
      const dir = end === "left" ? 1 : -1;
      const baseline = end === "left" ? x0 : x0 + w;
      const hoopX = baseline + dir * hoopInset;
      const boardX = baseline + dir * boardInset;
      const ftX = baseline + dir * keyLen;
      const keyX = Math.min(baseline, ftX);
      const keyW = Math.abs(ftX - baseline);
      const keyY = cy - keyHalf;
      const topY = y0 + cornerOffset;
      const bottomY = y0 + h - cornerOffset;
      const dy = Math.abs(topY - cy);
      const connectOffset =
        threeRx * Math.sqrt(Math.max(0, 1 - (dy * dy) / (threeRy * threeRy)));
      const connectX = hoopX + dir * connectOffset;
      const sweep = end === "left" ? 1 : 0;
      const ftSweepSolid = end === "left" ? 1 : 0;
      const ftSweepDash = end === "left" ? 1 : 0;
      const restrictedSweep = end === "left" ? 1 : 0;

      parts.unshift(
        `<rect x='${fmt(keyX)}' y='${fmt(keyY)}' width='${fmt(keyW)}' height='${fmt(keyHalf * 2)}' fill='${keyColor}' stroke='none'/>`,
      );
      parts.push(
        `<rect x='${fmt(keyX)}' y='${fmt(keyY)}' width='${fmt(keyW)}' height='${fmt(keyHalf * 2)}'/>`,
      );
      parts.push(
        `<path d='M ${fmt(ftX)} ${fmt(cy - ftR)} A ${fmt(ftR)} ${fmt(ftR)} 0 0 ${ftSweepSolid} ${fmt(ftX)} ${fmt(cy + ftR)}'/>`,
      );
      parts.push(
        `<path d='M ${fmt(ftX)} ${fmt(cy + ftR)} A ${fmt(ftR)} ${fmt(ftR)} 0 0 ${ftSweepDash} ${fmt(ftX)} ${fmt(cy - ftR)}' stroke-dasharray='6,8'/>`,
      );
      parts.push(
        `<path d='M ${fmt(baseline)} ${fmt(topY)} L ${fmt(connectX)} ${fmt(topY)} A ${fmt(threeRx)} ${fmt(threeRy)} 0 0 ${sweep} ${fmt(connectX)} ${fmt(bottomY)} L ${fmt(baseline)} ${fmt(bottomY)}'/>`,
      );
      parts.push(
        `<path d='M ${fmt(hoopX)} ${fmt(cy - restrictedR)} A ${fmt(restrictedR)} ${fmt(restrictedR)} 0 0 ${restrictedSweep} ${fmt(hoopX)} ${fmt(cy + restrictedR)}'/>`,
      );
      parts.push(
        `<line x1='${fmt(boardX)}' y1='${fmt(cy - boardHalf)}' x2='${fmt(boardX)}' y2='${fmt(cy + boardHalf)}' stroke-width='3'/>`,
      );
      parts.push(
        `<line x1='${fmt(boardX)}' y1='${fmt(cy)}' x2='${fmt(hoopX - dir * hoopR)}' y2='${fmt(cy)}' stroke='${rimColor}' stroke-width='3'/>`,
      );
      parts.push(
        `<circle cx='${fmt(hoopX)}' cy='${fmt(cy)}' r='${fmt(hoopR)}' stroke='${rimColor}' stroke-width='3.5'/>`,
      );
    });

    parts.push(`</g>`);
    return encode(
      `<svg xmlns='http://www.w3.org/2000/svg' width='${width}' height='${height}'>${defs}${parts.join("")}</svg>`,
    );
  }

  function buildVertical({ width, height, full, side }) {
    const pad = 8;
    const x0 = pad,
      y0 = pad,
      w = width - pad * 2,
      h = height - pad * 2;
    const courtMetersL = full ? 28 : 14;
    const courtMetersW = 15;
    const sx = w / courtMetersW;
    const sy = h / courtMetersL;
    const cx = x0 + w / 2;
    const keyLen = 5.8 * sy;
    const keyHalf = (4.9 * sx) / 2;
    const ftR = 1.8 * sx;
    const hoopInset = 1.575 * sy;
    const boardInset = 1.2 * sy;
    const boardHalf = (1.8 * sx) / 2;
    const restrictedR = 1.25 * sx;
    const cornerOffset = 0.9 * sx;
    const threeRx = 6.75 * sx;
    const threeRy = 6.75 * sy;
    const centerR = 1.8 * Math.min(sx, sy);
    const hoopR = 0.225 * Math.min(sx, sy);
    const parts = [];
    const ends = side ? [side] : ["top", "bottom"];

    parts.push(`<rect width='100%' height='100%' fill='url(#parquet)'/>`);
    parts.push(
      `<rect x='0' y='0' width='${width}' height='${height}' fill='none' stroke='${borderBg}' stroke-width='16'/>`,
    );
    parts.push(`<g stroke='${lineColor}' stroke-width='2.5' fill='none'>`);
    parts.push(
      `<rect x='${x0}' y='${y0}' width='${w}' height='${h}' stroke-width='3'/>`,
    );
    if (full) {
      const midY = y0 + h / 2;
      parts.push(
        `<line x1='${x0}' y1='${fmt(midY)}' x2='${x0 + w}' y2='${fmt(midY)}'/>`,
      );
      parts.push(
        `<circle cx='${fmt(cx)}' cy='${fmt(midY)}' r='${fmt(centerR)}'/>`,
      );
      parts.push(
        `<circle cx='${fmt(cx)}' cy='${fmt(midY)}' r='${fmt(0.6 * Math.min(sx, sy))}'/>`,
      );
    }

    ends.forEach((end) => {
      const dir = end === "top" ? 1 : -1;
      const baseline = end === "top" ? y0 : y0 + h;
      const hoopY = baseline + dir * hoopInset;
      const boardY = baseline + dir * boardInset;
      const ftY = baseline + dir * keyLen;
      const keyY = Math.min(baseline, ftY);
      const keyH = Math.abs(ftY - baseline);
      const keyX = cx - keyHalf;
      const leftX = x0 + cornerOffset;
      const rightX = x0 + w - cornerOffset;
      const dx = Math.abs(leftX - cx);
      const connectOffset =
        threeRy * Math.sqrt(Math.max(0, 1 - (dx * dx) / (threeRx * threeRx)));
      const connectY = hoopY + dir * connectOffset;
      const sweep = end === "top" ? 0 : 1;
      const ftSweepSolid = end === "top" ? 0 : 1;
      const ftSweepDash = end === "top" ? 0 : 1;
      const restrictedSweep = end === "top" ? 1 : 0;

      parts.unshift(
        `<rect x='${fmt(keyX)}' y='${fmt(keyY)}' width='${fmt(keyHalf * 2)}' height='${fmt(keyH)}' fill='${keyColor}' stroke='none'/>`,
      );
      parts.push(
        `<rect x='${fmt(keyX)}' y='${fmt(keyY)}' width='${fmt(keyHalf * 2)}' height='${fmt(keyH)}'/>`,
      );
      parts.push(
        `<path d='M ${fmt(cx - ftR)} ${fmt(ftY)} A ${fmt(ftR)} ${fmt(ftR)} 0 0 ${ftSweepSolid} ${fmt(cx + ftR)} ${fmt(ftY)}'/>`,
      );
      parts.push(
        `<path d='M ${fmt(cx + ftR)} ${fmt(ftY)} A ${fmt(ftR)} ${fmt(ftR)} 0 0 ${ftSweepDash} ${fmt(cx - ftR)} ${fmt(ftY)}' stroke-dasharray='6,8'/>`,
      );
      parts.push(
        `<path d='M ${fmt(leftX)} ${fmt(baseline)} L ${fmt(leftX)} ${fmt(connectY)} A ${fmt(threeRx)} ${fmt(threeRy)} 0 0 ${sweep} ${fmt(rightX)} ${fmt(connectY)} L ${fmt(rightX)} ${fmt(baseline)}'/>`,
      );
      parts.push(
        `<path d='M ${fmt(cx - restrictedR)} ${fmt(hoopY)} A ${fmt(restrictedR)} ${fmt(restrictedR)} 0 0 ${restrictedSweep} ${fmt(cx + restrictedR)} ${fmt(hoopY)}'/>`,
      );
      parts.push(
        `<line x1='${fmt(cx - boardHalf)}' y1='${fmt(boardY)}' x2='${fmt(cx + boardHalf)}' y2='${fmt(boardY)}' stroke-width='3'/>`,
      );
      parts.push(
        `<line x1='${fmt(cx)}' y1='${fmt(boardY)}' x2='${fmt(cx)}' y2='${fmt(hoopY - dir * hoopR)}' stroke='${rimColor}' stroke-width='3'/>`,
      );
      parts.push(
        `<circle cx='${fmt(cx)}' cy='${fmt(hoopY)}' r='${fmt(hoopR)}' stroke='${rimColor}' stroke-width='3.5'/>`,
      );
    });

    parts.push(`</g>`);
    return encode(
      `<svg xmlns='http://www.w3.org/2000/svg' width='${width}' height='${height}'>${defs}${parts.join("")}</svg>`,
    );
  }

  if (type === "full-horizontal")
    return buildHorizontal({ width: 850, height: 480, full: true });
  if (type === "full-vertical")
    return buildVertical({ width: 480, height: 850, full: true });
  if (type === "half-left")
    return buildHorizontal({
      width: 480,
      height: 480,
      full: false,
      side: "left",
    });
  if (type === "half-right")
    return buildHorizontal({
      width: 480,
      height: 480,
      full: false,
      side: "right",
    });
  if (type === "half-top")
    return buildVertical({ width: 480, height: 480, full: false, side: "top" });
  if (type === "half-bottom")
    return buildVertical({
      width: 480,
      height: 480,
      full: false,
      side: "bottom",
    });
  return "";
}

// ─── Frames & PDF / Drills Logic (Migrated from index.html) ───────────────────
let savedFrames = [];

function getCurrentSetTitle() {
  const input = document.querySelector(".tactical-play-title");
  const title = input?.value?.trim();
  return title || "CLUTCH Set";
}

function safeFileName(value) {
  return (
    String(value || "Clutch_Set")
      .trim()
      .replace(/[\\/:*?"<>|]+/g, "")
      .replace(/\s+/g, "_")
      .slice(0, 80) || "Clutch_Set"
  );
}

function escapeHtml(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (ch) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;",
      })[ch],
  );
}

function getFrameImage(frame) {
  return typeof frame === "string" ? frame : frame?.fullImage;
}

function loadImageSource(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function getCourtCanvasSize(courtType = "full-horizontal") {
  if (courtType === "full-vertical") return { width: 480, height: 850 };
  if (courtType?.startsWith("half-")) return { width: 480, height: 480 };
  return { width: 850, height: 480 };
}

function scaleDrawingItem(item, scaleX, scaleY) {
  const scaled = { ...item };
  ["x", "x1", "x2", "cpx"].forEach((key) => {
    if (scaled[key] !== undefined) scaled[key] *= scaleX;
  });
  ["y", "y1", "y2", "cpy"].forEach((key) => {
    if (scaled[key] !== undefined) scaled[key] *= scaleY;
  });
  return scaled;
}

async function renderFrameFromStateForExport(frame) {
  const state = typeof frame === "object" ? frame?.state : null;
  if (!state?.drawings?.length) return getFrameImage(frame);

  const { width, height } = getCourtCanvasSize(state.courtType);
  const canvas = document.createElement("canvas");
  canvas.width = width * 2;
  canvas.height = height * 2;
  const ctx = canvas.getContext("2d");
  const bg = await loadImageSource(
    getCourtSVG(
      state.courtType || "full-horizontal",
      state.courtTheme || currentCourtTheme,
    ),
  );
  ctx.drawImage(bg, 0, 0, canvas.width, canvas.height);

  const scaleX = canvas.width / (state.width || width);
  const scaleY = canvas.height / (state.height || height);
  const previousTheme = currentCourtTheme;
  currentCourtTheme = state.courtTheme || currentCourtTheme;
  (state.drawings || []).forEach((item) => {
    if (item.type === "piece" || item.type === "text") return;
    drawBasketballLine(ctx, scaleDrawingItem(item, scaleX, scaleY), false);
  });
  (state.drawings || []).forEach((item) => {
    if (item.type === "piece" || item.type === "text") {
      drawAnimatedMoveItem(
        ctx,
        item,
        item.x || 0,
        item.y || 0,
        scaleX,
        scaleY,
        1,
      );
    }
  });
  currentCourtTheme = previousTheme;
  await stampTacticalLogoOnCanvas(canvas, state.courtType || currentCourtType);
  return canvas.toDataURL("image/jpeg", 0.9);
}

function getMovableItems(state) {
  return (state?.drawings || []).filter(
    (item) => item.type === "piece" || item.type === "text",
  );
}

function findMatchingMoveItem(nextItems, currentItem) {
  const byId = nextItems.find(
    (item) => item.id && currentItem.id && item.id === currentItem.id,
  );
  if (byId) return byId;
  return nextItems.find(
    (item) =>
      item.type === currentItem.type &&
      item.text === currentItem.text &&
      item.pieceType === currentItem.pieceType,
  );
}

function drawAnimatedMoveItem(ctx, item, x, y, scaleX, scaleY, progress = 1) {
  const px = x * scaleX;
  const py = y * scaleY;
  ctx.save();
  ctx.globalAlpha = 0.22 + progress * 0.78;

  if (item.type === "piece") {
    const size = 34 * Math.min(scaleX, scaleY);
    const isDefense = item.pieceType === "defense";
    const isCone = item.pieceType === "cone";
    ctx.translate(px, py);
    ctx.rotate(((item.rotation || 0) * Math.PI) / 180);
    ctx.beginPath();
    ctx.arc(0, 0, size / 2, 0, Math.PI * 2);
    ctx.fillStyle = isCone ? "#f1c40f" : isDefense ? "#fc5c65" : "#45aaf2";
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
    ctx.fillStyle = isCone ? "#1a1a1a" : "#ffffff";
    ctx.font = `800 ${Math.max(12, size * 0.42)}px Inter, Arial, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(item.text || "", 0, 1);
  } else if (item.type === "text") {
    const fontSize = 15 * Math.min(scaleX, scaleY);
    const text = item.text || "";
    ctx.font = `800 ${Math.max(12, fontSize)}px Inter, Arial, sans-serif`;
    const paddingX = 12 * scaleX;
    const paddingY = 8 * scaleY;
    const metrics = ctx.measureText(text || "Metin");
    const width = Math.max(70 * scaleX, metrics.width + paddingX * 2);
    const height = Math.max(30 * scaleY, fontSize + paddingY * 2);
    ctx.fillStyle = "rgba(0,0,0,0.78)";
    ctx.strokeStyle = "rgba(255,255,255,0.68)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(px, py, width, height, 6 * Math.min(scaleX, scaleY));
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(text, px + paddingX, py + height / 2);
  }
  ctx.restore();
}

function drawMovementTrail(ctx, fromItem, toItem, scaleX, scaleY, progress) {
  const x1 = fromItem.x * scaleX;
  const y1 = fromItem.y * scaleY;
  const x2 = toItem.x * scaleX;
  const y2 = toItem.y * scaleY;
  if (Math.hypot(x2 - x1, y2 - y1) < 4) return;
  ctx.save();
  ctx.strokeStyle = "rgba(255, 138, 34, 0.78)";
  ctx.lineWidth = 3;
  ctx.setLineDash([8, 8]);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x1 + (x2 - x1) * progress, y1 + (y2 - y1) * progress);
  ctx.stroke();
  ctx.setLineDash([]);
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const headX = x1 + (x2 - x1) * progress;
  const headY = y1 + (y2 - y1) * progress;
  ctx.beginPath();
  ctx.moveTo(headX, headY);
  ctx.lineTo(
    headX - 12 * Math.cos(angle - Math.PI / 6),
    headY - 12 * Math.sin(angle - Math.PI / 6),
  );
  ctx.moveTo(headX, headY);
  ctx.lineTo(
    headX - 12 * Math.cos(angle + Math.PI / 6),
    headY - 12 * Math.sin(angle + Math.PI / 6),
  );
  ctx.stroke();
  ctx.restore();
}

function getSupportedTacticalVideoMime() {
  const types = [
    "video/mp4;codecs=avc1.42E01E",
    "video/mp4;codecs=h264",
    "video/mp4",
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
  ];
  return (
    types.find(
      (type) => window.MediaRecorder && MediaRecorder.isTypeSupported(type),
    ) || ""
  );
}

function loadFrameImages() {
  const loadImage = (src) =>
    new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });

  return Promise.all(
    savedFrames.map(async (frame) => {
      if (typeof frame === "string") {
        const image = await loadImage(frame);
        return { image, fullImage: image, baseImage: image, state: null };
      }
      const fullImage = await loadImage(frame.fullImage);
      const baseImage = await loadImage(frame.baseImage || frame.fullImage);
      return { ...frame, image: fullImage, fullImage, baseImage };
    }),
  );
}

function drawAnimatedFrame(
  ctx,
  frames,
  elapsedMs,
  width,
  height,
  holdMs = 450,
  moveMs = 1200,
) {
  const frameCount = frames.length;
  const segmentMs = holdMs + moveMs;
  const maxMs = Math.max(1, (frameCount - 1) * segmentMs + holdMs);
  const safeElapsed = Math.min(elapsedMs, maxMs - 1);
  const rawIndex = Math.min(
    frameCount - 1,
    Math.floor(safeElapsed / segmentMs),
  );
  const localMs = safeElapsed - rawIndex * segmentMs;
  const inMove = rawIndex < frameCount - 1 && localMs > holdMs;
  const progress = inMove ? Math.min(1, (localMs - holdMs) / moveMs) : 0;
  const ease =
    progress < 0.5
      ? 2 * progress * progress
      : 1 - Math.pow(-2 * progress + 2, 2) / 2;
  const current = frames[rawIndex];
  const next = frames[Math.min(frameCount - 1, rawIndex + 1)];
  const bg = inMove
    ? next.baseImage || current.baseImage || current.image
    : current.fullImage || current.image;

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#08090d";
  ctx.fillRect(0, 0, width, height);

  const drawImageCover = (img, alpha = 1) => {
    const scale = Math.min(width / img.width, height / img.height);
    const w = img.width * scale;
    const h = img.height * scale;
    const x = (width - w) / 2;
    const y = (height - h) / 2;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, x, y, w, h);
    ctx.restore();
    return {
      x,
      y,
      w,
      h,
      scaleX: w / (current.state?.width || img.width),
      scaleY: h / (current.state?.height || img.height),
    };
  };

  const placement = drawImageCover(bg, 1);

  if (inMove && current.state && next.state) {
    const currentItems = getMovableItems(current.state);
    const nextItems = getMovableItems(next.state);
    ctx.save();
    ctx.translate(placement.x, placement.y);
    currentItems.forEach((item) => {
      const target = findMatchingMoveItem(nextItems, item) || item;
      const x = item.x + ((target.x ?? item.x) - item.x) * ease;
      const y = item.y + ((target.y ?? item.y) - item.y) * ease;
      drawMovementTrail(
        ctx,
        item,
        target,
        placement.scaleX,
        placement.scaleY,
        ease,
      );
      drawAnimatedMoveItem(
        ctx,
        { ...item, text: target.text || item.text },
        x,
        y,
        placement.scaleX,
        placement.scaleY,
        ease,
      );
    });
    nextItems
      .filter((item) => !findMatchingMoveItem(currentItems, item))
      .forEach((item) =>
        drawAnimatedMoveItem(
          ctx,
          item,
          item.x,
          item.y,
          placement.scaleX,
          placement.scaleY,
          ease,
        ),
      );
    ctx.restore();
  }

  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,0.44)";
  ctx.fillRect(0, height - 54, width, 54);
  ctx.fillStyle = "#ff8a22";
  ctx.font = "800 22px Inter, Arial, sans-serif";
  ctx.fillText(`Aksiyon ${rawIndex + 1}/${frameCount}`, 22, height - 20);
  ctx.fillStyle = "rgba(255,255,255,0.66)";
  ctx.font = "700 13px Inter, Arial, sans-serif";
  ctx.fillText("CLUTCH Tactical Pad", width - 170, height - 22);
  ctx.restore();

  return maxMs;
}

export async function saveActionFrame() {
  const wrapper = document.getElementById("tacticalBoardWrapper");
  if (!wrapper) return;
  try {
    const state = window.tacticalBoard?.getState
      ? window.tacticalBoard.getState()
      : null;
    const canvas = await captureTacticalBoardCanvas(wrapper, {
      scale: 2,
      backgroundColor: null,
    });
    await stampTacticalLogoOnCanvas(
      canvas,
      state?.courtType || currentCourtType,
    );
    const imgData = canvas.toDataURL("image/jpeg", 0.9);
    let baseImgData = imgData;
    const draggables = document.getElementById("draggablesContainer");
    if (draggables) {
      const oldVisibility = draggables.style.visibility;
      draggables.style.visibility = "hidden";
      const baseCanvas = await captureTacticalBoardCanvas(wrapper, {
        scale: 2,
        backgroundColor: null,
      });
      await stampTacticalLogoOnCanvas(
        baseCanvas,
        state?.courtType || currentCourtType,
      );
      baseImgData = baseCanvas.toDataURL("image/jpeg", 0.9);
      draggables.style.visibility = oldVisibility;
    }
    savedFrames.push({ fullImage: imgData, baseImage: baseImgData, state });
    updateFramesUI();
    showToast(
      `Sayfa ${savedFrames.length} kaydedildi. Aksiyona devam edebilirsiniz.`,
    );
  } catch (err) {
    console.error("Frame kaydetme hatası:", err);
    showToast("❌ Sayfa kaydedilirken hata oluştu.");
  }
}

export function updateFramesUI() {
  const container = document.getElementById("framesBadgeContainer");
  const phaseCounter = document.getElementById("phaseCounterLabel");
  if (phaseCounter)
    phaseCounter.textContent = `${Math.max(savedFrames.length, 1)}/${Math.max(savedFrames.length, 1)}`;
  if (!container) return;
  if (savedFrames.length === 0) {
    container.innerHTML = "Henüz faz kaydedilmedi.";
    return;
  }
  container.innerHTML = "";
  savedFrames.forEach((frame, index) => {
    const badge = document.createElement("button");
    badge.className = "frame-badge";
    badge.type = "button";
    const imageData = typeof frame === "string" ? frame : frame.fullImage;
    badge.innerHTML = imageData
      ? `<img src="${imageData}" alt="Faz ${index + 1}"><span>Phase ${index + 1}</span>`
      : `<span>Phase ${index + 1}</span>`;
    container.appendChild(badge);
  });
}

export function openTemplateModal() {
  document.getElementById("tacticalTemplateModal")?.classList.remove("hidden");
}

export function closeTemplateModal() {
  document.getElementById("tacticalTemplateModal")?.classList.add("hidden");
}

export function startTemplate(courtType = "full-horizontal", formation = "") {
  if (window.tacticalBoard) {
    window.tacticalBoard.changeCourtType(courtType);
    const select = document.getElementById("courtTypeSelect");
    if (select) select.value = courtType;
    if (formation) {
      setTimeout(() => window.tacticalBoard?.applyFormation(formation), 120);
    }
  }
  closeTemplateModal();
  showToast(formation ? "Şablon sahaya uygulandı." : "Boş şablon açıldı.");
}

export function duplicateLastActionFrame() {
  if (savedFrames.length === 0) {
    saveActionFrame();
    return;
  }
  const last = savedFrames[savedFrames.length - 1];
  savedFrames.push(
    typeof last === "string"
      ? last
      : {
          fullImage: last.fullImage,
          baseImage: last.baseImage,
          state: last.state
            ? {
                ...last.state,
                drawings: (last.state.drawings || []).map((item) => ({
                  ...item,
                })),
              }
            : null,
        },
  );
  updateFramesUI();
  showToast(`Faz ${savedFrames.length} klonlandı.`);
}

export function createEmptyActionFrame() {
  if (window.tacticalBoard?.clearBoard) {
    window.tacticalBoard.clearBoard();
  }
  showToast("Boş faz hazır. Oyuncuları veya aksiyonları ekleyebilirsiniz.");
}

export function resetActionFrames() {
  if (
    confirm(
      "Kaydettiğiniz tüm sayfaları silip senaryoya baştan başlamak istiyor musunuz?",
    )
  ) {
    savedFrames = [];
    updateFramesUI();
    showToast("Senaryo hafızası sıfırlandı.");
  }
}

export async function previewActionAnimation() {
  if (savedFrames.length < 2) {
    showToast("Animasyon için en az 2 sayfa kaydedin.");
    return;
  }

  const images = await loadFrameImages();
  const overlay = document.createElement("div");
  overlay.style.cssText =
    "position:fixed; inset:0; z-index:10050; background:rgba(0,0,0,0.78); display:flex; align-items:center; justify-content:center; padding:24px;";
  const panel = document.createElement("div");
  panel.style.cssText =
    "width:min(920px,96vw); background:#11131a; border:1px solid rgba(255,255,255,0.12); border-radius:14px; padding:14px; box-shadow:0 30px 80px rgba(0,0,0,0.55);";
  const close = document.createElement("button");
  close.className = "btn";
  close.textContent = "Kapat";
  close.style.cssText = "float:right; margin-bottom:10px;";
  const canvas = document.createElement("canvas");
  canvas.width = images[0].image.width;
  canvas.height = images[0].image.height;
  canvas.style.cssText =
    "width:100%; height:auto; display:block; border-radius:10px; background:#000;";
  panel.appendChild(close);
  panel.appendChild(canvas);
  overlay.appendChild(panel);
  document.body.appendChild(overlay);

  const ctx = canvas.getContext("2d");
  let start = performance.now();
  let rafId = null;

  const tick = (now) => {
    const total = drawAnimatedFrame(
      ctx,
      images,
      (now - start) % ((images.length - 1) * 1650 + 450),
      canvas.width,
      canvas.height,
    );
    if (now - start > total + 700) start = now;
    rafId = requestAnimationFrame(tick);
  };

  close.onclick = () => {
    cancelAnimationFrame(rafId);
    overlay.remove();
  };
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) close.click();
  });
  rafId = requestAnimationFrame(tick);
}

export async function exportActionAnimationVideo() {
  if (savedFrames.length < 2) {
    showToast("Video için en az 2 sayfa kaydedin.");
    return;
  }
  if (!window.MediaRecorder) {
    alert("Bu cihaz/tarayıcı video kaydını desteklemiyor.");
    return;
  }

  const mimeType = getSupportedTacticalVideoMime();
  const images = await loadFrameImages();
  const exportCanvas = document.createElement("canvas");
  exportCanvas.width = images[0].image.width;
  exportCanvas.height = images[0].image.height;
  const ctx = exportCanvas.getContext("2d");
  const fps = 30;
  const stream = exportCanvas.captureStream(fps);
  const recorderOptions = mimeType
    ? { mimeType, videoBitsPerSecond: 7000000 }
    : { videoBitsPerSecond: 7000000 };
  const recorder = new MediaRecorder(stream, recorderOptions);
  const chunks = [];

  recorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) chunks.push(event.data);
  };

  const stopped = new Promise((resolve) => {
    recorder.onstop = () => resolve();
  });

  const holdMs = 450;
  const moveMs = 1200;
  const totalMs = (images.length - 1) * (holdMs + moveMs) + holdMs;
  let elapsed = 0;
  showToast("Animasyonlu video hazırlanıyor...");
  recorder.start();

  await new Promise((resolve) => {
    const interval = setInterval(() => {
      drawAnimatedFrame(
        ctx,
        images,
        elapsed,
        exportCanvas.width,
        exportCanvas.height,
        holdMs,
        moveMs,
      );
      elapsed += 1000 / fps;
      if (elapsed >= totalMs + 250) {
        clearInterval(interval);
        recorder.stop();
        resolve();
      }
    }, 1000 / fps);
  });

  await stopped;
  const type = mimeType || "video/webm";
  const blob = new Blob(chunks, { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const isMp4 = type.includes("mp4");
  a.href = url;
  a.download = `Clutch_Tactical_Animasyon.${isMp4 ? "mp4" : "webm"}`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast(
    isMp4
      ? "Animasyonlu MP4 indirildi."
      : "Animasyonlu video indirildi. MP4 desteklenmediği için WebM verildi.",
  );
}

export async function exportSetToPDF() {
  if (savedFrames.length === 0) {
    alert(
      "Lütfen önce taktik tahtasında çizim yapıp 'Mevcut Sayfayı Kaydet' butonuna basın!",
    );
    return;
  }

  const setTitle = getCurrentSetTitle();
  const pdf = new jsPDF("l", "mm", "a4");
  const startX = 15;
  const startY = 20;
  const gapX = 10;
  const gapY = 15;
  const imgWidth = 125;
  const imgHeight = (480 / 850) * imgWidth;

  pdf.setFontSize(16);
  pdf.text(setTitle, startX, 12);
  pdf.setFontSize(10);

  let x = startX;
  let y = startY;

  for (let index = 0; index < savedFrames.length; index++) {
    const imgData = savedFrames[index];
    if (index > 0 && index % 4 === 0) {
      pdf.addPage();
      pdf.setFontSize(16);
      pdf.text(`${setTitle} (Devam)`, startX, 12);
      pdf.setFontSize(10);
    }

    const col = index % 2;
    const row = Math.floor((index % 4) / 2);

    x = startX + col * (imgWidth + gapX);
    y = startY + row * (imgHeight + gapY);

    const exportImage = await renderFrameFromStateForExport(imgData);
    pdf.addImage(exportImage, "JPEG", x, y, imgWidth, imgHeight);
    pdf.text(`Aksiyon ${index + 1}`, x, y - 3);
  }

  pdf.save(`${safeFileName(setTitle)}.pdf`);
  showToast("PDF hazırlandı ve indirildi!");
}

export function openDrillSaveModal() {
  const modal = document.getElementById("drillSaveModal");
  const titleInput = document.getElementById("drillSaveTitle");
  const categorySelect = document.getElementById("drillSaveCategory");
  if (modal) modal.style.display = "flex";
  if (titleInput) {
    titleInput.value = getCurrentSetTitle();
    titleInput.focus();
    titleInput.select();
  }
  if (categorySelect) categorySelect.value = "Taktik Set";
}

export function closeDrillSaveModal() {
  const modal = document.getElementById("drillSaveModal");
  if (modal) modal.style.display = "none";
}

export async function saveDrill() {
  const titleInput = document.getElementById("drillSaveTitle");
  const categorySelect = document.getElementById("drillSaveCategory");
  if (!titleInput || !categorySelect) return;

  const title = titleInput.value.trim() || getCurrentSetTitle();
  const category = categorySelect.value;

  if (!title) return showToast("Lütfen dril adını giriniz!");

  const wrapper = document.getElementById("tacticalBoardWrapper");
  if (!wrapper) return;

  try {
    const canvas = await captureTacticalBoardCanvas(wrapper, {
      scale: 2,
      backgroundColor: null,
    });
    await stampTacticalLogoOnCanvas(
      canvas,
      window.tacticalBoard?.getState?.()?.courtType || currentCourtType,
    );
    const imageData = canvas.toDataURL("image/jpeg", 0.8);

    await db.drills.add({
      teamId: getActiveTeamId(),
      title: title,
      category: category,
      imageData: imageData,
      frames: savedFrames.map((frame) => ({
        fullImage: getFrameImage(frame),
        baseImage: typeof frame === "string" ? frame : frame.baseImage,
        state: typeof frame === "string" ? null : frame.state,
      })),
      tacticalState: window.tacticalBoard?.getState
        ? window.tacticalBoard.getState()
        : null,
      createdAt: new Date().toISOString(),
    });

    showToast("Set Drill Kütüphanesi'ne kaydedildi.");
    closeDrillSaveModal();
    renderDrills();
  } catch (err) {
    console.error("Dril kaydetme hatası:", err);
    showToast("❌ Dril kaydedilirken hata oluştu.");
  }
}

export async function renderDrills() {
  const searchInput = document.getElementById("drillSearch");
  if (!searchInput) return;

  const search = searchInput.value.toLowerCase();
  const categorySelect = document.getElementById("drillCategoryFilter");
  if (!categorySelect) return;
  const category = categorySelect.value;
  const container = document.getElementById("drillsList");
  if (!container) return;

  container.innerHTML = "";

  try {
    let drills = await getTeamItems("drills");

    drills = drills.filter((d) => {
      const matchesSearch = d.title.toLowerCase().includes(search);
      const matchesCategory = category === "Tümü" || d.category === category;
      return matchesSearch && matchesCategory;
    });

    if (drills.length === 0) {
      container.innerHTML =
        '<div style="grid-column: 1 / -1; text-align: center; color: #666; padding: 40px;">Henüz dril bulunmuyor.</div>';
      return;
    }

    drills
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .forEach((d) => {
        container.innerHTML += `
            <div class="card" style="padding: 0; overflow: hidden; border: 1px solid var(--border-color); transition: 0.3s;" onmouseover="this.style.transform='translateY(-5px)'" onmouseout="this.style.transform='translateY(0)'">
                <div style="height: 160px; background: #c8894f; display: flex; align-items: center; justify-content: center; overflow: hidden;">
                    <img src="${d.imageData}" style="width: 100%; height: 100%; object-fit: contain;">
                </div>
                <div style="padding: 15px;">
                    <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 12px;">
                        <h3 style="font-size: 14px; margin: 0; color: #fff; line-height: 1.2;">${escapeHtml(d.title)}</h3>
                        <span class="tag" style="background: rgba(255,107,0,0.1); color: var(--primary-orange); padding: 2px 8px; border-radius: 4px; font-size: 9px; font-weight: 800;">${escapeHtml(d.category)}</span>
                    </div>
                    <div style="display: flex; gap: 8px;">
                        <button class="btn" style="flex: 1; font-size: 11px; padding: 6px; background: rgba(255,255,255,0.05);" onclick="window.viewDrill(${d.id})">👁️ İncele</button>
                        <button class="btn" style="flex: 1; font-size: 11px; padding: 6px; background: rgba(255,107,0,0.12); color: var(--primary-orange);" onclick="window.exportDrillToPDF(${d.id})">PDF Al</button>
                        <button class="btn" style="color: var(--danger); border-color: rgba(252,92,101,0.2); font-size: 11px; padding: 6px; background: transparent;" onclick="window.deleteDrill(${d.id})">🗑️ Sil</button>
                    </div>
                </div>
            </div>
        `;
      });
  } catch (err) {
    console.error("Drilleri listeleme hatası:", err);
  }
}

export async function exportDrillToPDF(id) {
  try {
    const drill = await db.drills.get(id);
    if (!drill) return;

    const pdf = new jsPDF("l", "mm", "a4");
    const frames =
      Array.isArray(drill.frames) && drill.frames.length > 0
        ? drill.frames.map((frame) => getFrameImage(frame)).filter(Boolean)
        : [drill.imageData].filter(Boolean);
    const title = drill.title || "Clutch Set";
    const category = drill.category || "Taktik Set";
    const startX = 15;
    const startY = 24;
    const gapX = 10;
    const gapY = 17;
    const imgWidth = 125;
    const imgHeight = (480 / 850) * imgWidth;

    pdf.setFontSize(16);
    pdf.text(title, startX, 12);
    pdf.setFontSize(9);
    pdf.text(`Kategori: ${category}`, startX, 18);

    frames.forEach((imageData, index) => {
      if (index > 0 && index % 4 === 0) {
        pdf.addPage();
        pdf.setFontSize(16);
        pdf.text(`${title} (Devam)`, startX, 12);
        pdf.setFontSize(9);
        pdf.text(`Kategori: ${category}`, startX, 18);
      }

      const col = index % 2;
      const row = Math.floor((index % 4) / 2);
      const x = startX + col * (imgWidth + gapX);
      const y = startY + row * (imgHeight + gapY);

      pdf.addImage(imageData, "JPEG", x, y, imgWidth, imgHeight);
      pdf.text(`Aksiyon ${index + 1}`, x, y - 3);
    });

    pdf.save(`${safeFileName(title)}.pdf`);
    showToast("PDF indirildi.");
  } catch (err) {
    console.error("Dril PDF hatası:", err);
    showToast("PDF hazırlanırken hata oluştu.");
  }
}

export async function deleteDrill(id) {
  if (!confirm("Bu drili kütüphaneden silmek istediğinize emin misiniz?"))
    return;
  try {
    await db.drills.delete(id);
    renderDrills();
    showToast("Dril silindi.");
  } catch (err) {
    console.error("Dril silme hatası:", err);
    showToast("❌ Dril silinirken hata oluştu.");
  }
}

export async function viewDrill(id) {
  try {
    const drill = await db.drills.get(id);
    if (!drill) return;

    document.getElementById("drillPreviewOverlay")?.remove();
    const overlay = document.createElement("div");
    overlay.id = "drillPreviewOverlay";
    overlay.style.cssText =
      "position:fixed; inset:0; z-index:10060; background:rgba(0,0,0,0.78); display:flex; align-items:center; justify-content:center; padding:24px;";
    const previewFrames =
      Array.isArray(drill.frames) && drill.frames.length > 0
        ? drill.frames.map((frame) => getFrameImage(frame)).filter(Boolean)
        : [drill.imageData].filter(Boolean);
    const framesHtml = previewFrames
      .map(
        (imageData, index) => `
            <div style="background:#c8894f; border:1px solid rgba(255,255,255,0.12); border-radius:12px; padding:10px;">
                <div style="display:flex; justify-content:space-between; align-items:center; color:#fff; font-size:12px; font-weight:800; margin-bottom:8px;">
                    <span>Faz ${index + 1}</span>
                    <span style="color:#ffb347;">${previewFrames.length} faz</span>
                </div>
                <img src="${imageData}" alt="${escapeHtml(drill.title)} Faz ${index + 1}" style="display:block; width:100%; max-height:${previewFrames.length > 1 ? "320px" : "62vh"}; object-fit:contain; border-radius:8px;">
            </div>
        `,
      )
      .join("");

    overlay.innerHTML = `
            <div style="width:min(1040px,96vw); max-height:92vh; overflow:auto; background:#11131a; border:1px solid rgba(255,255,255,0.12); border-radius:14px; padding:18px; box-shadow:0 30px 90px rgba(0,0,0,0.55);">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:16px; margin-bottom:14px;">
                    <div>
                        <h2 style="margin:0 0 6px; color:#ff6b00; font-size:24px;">${escapeHtml(drill.title)}</h2>
                        <p style="margin:0; color:#aaa; font-size:13px;">Kategori: ${escapeHtml(drill.category || "Taktik Set")} · ${previewFrames.length} faz</p>
                    </div>
                    <button class="btn" data-close-preview style="padding:8px 14px; background:#252833; color:#fff;">Kapat</button>
                </div>
                <div style="display:grid; grid-template-columns:repeat(${previewFrames.length > 1 ? 2 : 1}, minmax(0, 1fr)); gap:12px;">
                    ${framesHtml}
                </div>
                <div style="display:flex; flex-wrap:wrap; gap:10px; justify-content:flex-end; margin-top:16px;">
                    <button class="btn" data-print-preview style="padding:10px 22px; background:#252833; color:#fff;">Yazdır</button>
                    <button class="btn primary" data-pdf-preview style="padding:10px 22px;">PDF Al</button>
                </div>
            </div>
        `;

    const closePreview = () => overlay.remove();
    overlay
      .querySelector("[data-close-preview]")
      ?.addEventListener("click", closePreview);
    overlay
      .querySelector("[data-print-preview]")
      ?.addEventListener("click", () => window.print());
    overlay
      .querySelector("[data-pdf-preview]")
      ?.addEventListener("click", () => exportDrillToPDF(drill.id));
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) closePreview();
    });
    document.addEventListener("keydown", function onPreviewKey(event) {
      if (event.key === "Escape") {
        closePreview();
        document.removeEventListener("keydown", onPreviewKey);
      }
    });
    document.body.appendChild(overlay);
    return;

    const win = window.open("");
    win.document.write(`
        <html>
            <head><title>${escapeHtml(drill.title)}</title></head>
            <body style="margin:0; background:#1a1a20; display:flex; flex-direction:column; align-items:center; justify-content:center; color:#fff; font-family:sans-serif; height: 100vh;">
                <div style="text-align: center; max-width: 900px; padding: 20px;">
                    <h2 style="margin-bottom:10px; color:#ff6b00;">${escapeHtml(drill.title)}</h2>
                    <p style="color:#aaa; margin-bottom:20px;">Kategori: ${escapeHtml(drill.category)}</p>
                    <img src="${drill.imageData}" style="width:100%; border:1px solid #333; border-radius:12px; box-shadow: 0 20px 50px rgba(0,0,0,0.5);">
                    <div style="margin-top:30px;">
                        <button onclick="window.print()" style="padding:10px 25px; background:#333; border:1px solid #444; color:#fff; border-radius:8px; cursor:pointer; font-weight:bold; margin-right:10px;">🖨️ Yazdır</button>
                        <button onclick="window.opener.exportDrillToPDF(${drill.id})" style="padding:10px 25px; background:#ff6b00; border:none; color:#fff; border-radius:8px; cursor:pointer; font-weight:bold; margin-right:10px;">PDF Al</button>
                        <button onclick="window.close()" style="padding:10px 25px; background:#333; border:1px solid #444; color:#fff; border-radius:8px; cursor:pointer; font-weight:bold;">Kapat</button>
                    </div>
                </div>
            </body>
        </html>
    `);
  } catch (err) {
    console.error("Dril görüntüleme hatası:", err);
  }
}
