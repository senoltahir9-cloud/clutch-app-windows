(function bootstrapClutchSecurity() {
  "use strict";

  const allowedInlineHandlers = new Set([
    "onclick",
    "onchange",
    "oninput",
    "onkeypress",
    "onkeydown",
    "onkeyup",
    "onmousedown",
    "onmouseup",
    "ontouchstart",
    "ontouchmove",
    "ontouchend",
  ]);
  const safeHandlerPattern =
    /^(?:event\.(?:preventDefault|stopPropagation)\(\);?\s*)*(?:(?:window\.)?[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)?\([^;{}]*\);?\s*)+$/;
  const blockedElements = new Set([
    "SCRIPT",
    "OBJECT",
    "EMBED",
    "BASE",
    "META",
  ]);

  function isSafeUrl(value, tagName, attributeName) {
    const url = String(value || "").trim();
    if (!url) return true;
    if (/^(?:javascript|vbscript):/i.test(url)) return false;
    if (/^data:/i.test(url)) {
      return (
        tagName === "IMG" &&
        attributeName === "src" &&
        /^data:image\//i.test(url)
      );
    }
    return true;
  }

  function sanitizeFragment(html) {
    const template = document.createElement("template");
    innerHtmlDescriptor.set.call(template, String(html));
    const elements = template.content.querySelectorAll("*");

    for (const element of elements) {
      if (blockedElements.has(element.tagName)) {
        element.remove();
        continue;
      }
      if (
        element.tagName === "IFRAME" &&
        !element.hasAttribute("data-clutch-report-frame")
      ) {
        element.remove();
        continue;
      }
      for (const attribute of Array.from(element.attributes)) {
        const name = attribute.name.toLowerCase();
        if (name.startsWith("on")) {
          if (
            !allowedInlineHandlers.has(name) ||
            !safeHandlerPattern.test(attribute.value.trim())
          ) {
            element.removeAttribute(attribute.name);
          }
          continue;
        }
        if (
          (name === "href" || name === "src" || name === "action") &&
          !isSafeUrl(attribute.value, element.tagName, name)
        ) {
          element.removeAttribute(attribute.name);
        }
      }
    }
    return template.innerHTML;
  }

  const innerHtmlDescriptor = Object.getOwnPropertyDescriptor(
    Element.prototype,
    "innerHTML",
  );
  if (innerHtmlDescriptor?.set && innerHtmlDescriptor?.get) {
    Object.defineProperty(Element.prototype, "innerHTML", {
      configurable: true,
      enumerable: innerHtmlDescriptor.enumerable,
      get: innerHtmlDescriptor.get,
      set(value) {
        innerHtmlDescriptor.set.call(this, sanitizeFragment(value));
      },
    });
  }

  const nativeInsertAdjacentHTML = Element.prototype.insertAdjacentHTML;
  Element.prototype.insertAdjacentHTML = function insertAdjacentHTML(
    position,
    value,
  ) {
    return nativeInsertAdjacentHTML.call(
      this,
      position,
      sanitizeFragment(value),
    );
  };

  function improveAccessibility(root = document) {
    root
      .querySelectorAll("button:not([type])")
      .forEach((button) => button.setAttribute("type", "button"));
    root.querySelectorAll("img:not([alt])").forEach((image) => {
      image.alt = image.id || image.className ? "Clutch görseli" : "";
    });
    root
      .querySelectorAll("[onclick]:not(button):not(a):not(input):not(select)")
      .forEach((element) => {
        if (!element.hasAttribute("role"))
          element.setAttribute("role", "button");
        if (!element.hasAttribute("tabindex"))
          element.setAttribute("tabindex", "0");
      });
  }

  document.addEventListener("keydown", (event) => {
    const target = event.target;
    if (
      (event.key === "Enter" || event.key === " ") &&
      target instanceof HTMLElement &&
      target.getAttribute("role") === "button" &&
      target.hasAttribute("onclick")
    ) {
      event.preventDefault();
      target.click();
    }
  });

  document.addEventListener("click", (event) => {
    const anchor = event.target.closest?.("a[href]");
    if (!anchor) return;
    let url;
    try {
      url = new URL(anchor.href, window.location.href);
    } catch {
      event.preventDefault();
      return;
    }
    if (url.protocol === "http:") {
      event.preventDefault();
      return;
    }
    if (url.protocol === "https:" || url.protocol === "mailto:") {
      if (window.clutchDesktop?.openExternal) {
        event.preventDefault();
        window.clutchDesktop.openExternal(url.toString()).catch(console.error);
      }
    }
  });

  async function saveRecoveryBackup() {
    if (!window.clutchDesktop?.saveRecoveryBackup || !window.db?.export) return;
    try {
      const blob = await window.db.export({ prettyJson: false });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      await window.clutchDesktop.saveRecoveryBackup(bytes);
    } catch (error) {
      console.warn("[Recovery] Otomatik yedek alınamadı:", error);
    }
  }

  window.addEventListener("error", () => saveRecoveryBackup());
  window.addEventListener("unhandledrejection", () => saveRecoveryBackup());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") saveRecoveryBackup();
  });
  window.addEventListener("beforeunload", () => saveRecoveryBackup());

  document.addEventListener("DOMContentLoaded", () => {
    improveAccessibility();
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        mutation.addedNodes.forEach((node) => {
          if (node instanceof Element) improveAccessibility(node);
        });
      }
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
    window.setTimeout(saveRecoveryBackup, 2000);
    window.setInterval(saveRecoveryBackup, 5 * 60 * 1000);
  });

  window.clutchSecurity = Object.freeze({ sanitizeFragment });
})();
