import { showToast } from "./ui_utils";

let cachedSections = null;
let cachedMenuItems = null;

function getSections() {
  if (!cachedSections || cachedSections.length === 0)
    cachedSections = document.querySelectorAll(".section");
  return cachedSections;
}

function getMenuItems() {
  if (!cachedMenuItems || cachedMenuItems.length === 0)
    cachedMenuItems = document.querySelectorAll(".menu-item");
  return cachedMenuItems;
}

export function toggleCategory(el) {
  // el might be the menu-group itself (from HTML: toggleCategory(this.parentElement))
  // or the menu-header (from toggleCategory(this))
  let group;
  if (el && el.classList && el.classList.contains("menu-group")) {
    group = el;
  } else if (el && el.parentElement) {
    group = el.parentElement;
  }
  if (group && group.classList) {
    group.classList.toggle("open");
  }
}

export function switchTab(tabId, menuElement, renderCallbacks = {}) {
  // Hide all sections
  getSections().forEach((s) => {
    s.classList.remove("active");
  });

  // Show target section
  const target = document.getElementById(tabId);
  if (target) {
    // Force reflow before adding active class for animation
    void target.offsetWidth;
    target.classList.add("active");
  }

  if (tabId === "pro-video") {
    const mainContent = document.querySelector(".main-content");
    if (mainContent) mainContent.scrollTop = 0;
  }

  // Update menu active state
  getMenuItems().forEach((item) => item.classList.remove("active"));
  if (menuElement) menuElement.classList.add("active");

  // Trigger render callback if any
  if (renderCallbacks[tabId]) {
    renderCallbacks[tabId]();
  }

  // Handle mobile/tablet menu close
  if (window.innerWidth <= 1024) {
    const sidebar = document.querySelector(".sidebar");
    const overlay = document.getElementById("mobileMenuOverlay");
    if (sidebar) sidebar.classList.remove("open");
    if (overlay) {
      overlay.classList.remove("active");
      overlay.style.opacity = "0";
    }
  }
}

export function toggleMobileMenu() {
  const sidebar = document.querySelector(".sidebar");
  const overlay = document.getElementById("mobileMenuOverlay");
  if (!sidebar) return;

  if (sidebar.classList.contains("open")) {
    sidebar.classList.remove("open");
    if (overlay) {
      overlay.classList.remove("active");
      overlay.style.opacity = "0";
    }
  } else {
    sidebar.classList.add("open");
    if (overlay) {
      overlay.style.display = "block";
      setTimeout(() => {
        overlay.classList.add("active");
        overlay.style.opacity = "1";
      }, 10);
    }
  }
}
