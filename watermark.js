/* Kavishka Universal Developer Watermark */

(function () {
  "use strict";

  var WATERMARK_ID = "kavishka-developer-watermark";
  var FACEBOOK_URL = "https://www.facebook.com/share/1H4uF8R61m/";

  function getFooter() {
    return document.querySelector(
      "footer, .foot, #footer, [role='contentinfo']"
    );
  }

  function createWatermark() {
    var box = document.createElement("div");

    box.id = WATERMARK_ID;

    box.style.cssText =
      "width:100%;" +
      "display:flex;" +
      "justify-content:flex-end;" +
      "align-items:center;" +
      "padding:10px 10px;" +
      "box-sizing:border-box;" +
      "font-family:Arial,sans-serif;" +
      "font-size:12px;" +
      "color:#888;" +
      "position:relative;" +
      "z-index:10;";

    var text = document.createElement("span");
    text.textContent = "Build by ";

    var link = document.createElement("a");

    link.href = FACEBOOK_URL;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Kavishka";

    link.style.cssText =
      "color:#EB320E;" +
      "text-decoration:none;" +
      "font-weight:600;" +
      "cursor:pointer;";

    box.appendChild(text);
    box.appendChild(link);

    return box;
  }

  function placeWatermark() {

    var footer = getFooter();

    if (!footer || !footer.parentNode) return;

    var watermark = document.getElementById(WATERMARK_ID);

    if (!watermark) {
      watermark = createWatermark();
    }

    if (
      watermark.parentNode !== footer.parentNode ||
      watermark.nextElementSibling !== footer
    ) {
      footer.parentNode.insertBefore(watermark, footer);
    }
  }

  function init() {

    placeWatermark();

    var observer = new MutationObserver(function () {
      placeWatermark();
    });

    observer.observe(document.documentElement, {
      childList: true,
      subtree: true
    });

  }

  if (document.readyState === "loading") {

    document.addEventListener(
      "DOMContentLoaded",
      init,
      { once: true }
    );

  } else {

    init();

  }

})();
