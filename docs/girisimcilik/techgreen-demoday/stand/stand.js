// Shared booth-material helpers: draws the OBA logo into every .logo element.
// The robot drawing ([data-svg]) and the contact line ([data-contact]) are filled
// by uretim/render-stand.mjs, because file:// pages cannot fetch files.
(function () {
  var MARK =
    '<svg viewBox="0 0 100 100" aria-hidden="true">' +
    '<circle class="ring" cx="50" cy="50" r="40" fill="none" stroke-width="9"/>' +
    '<circle class="crown" cx="50" cy="50" r="21"/>' +
    '<circle class="gap" cx="78.3" cy="21.7" r="15.5"/>' +
    '<circle class="bot" cx="78.3" cy="21.7" r="10"/></svg>';
  document.querySelectorAll(".logo").forEach(function (l) {
    var tag = l.dataset.tag === "no" ? "" : "<i>Otonom Bahçe Asistanı</i>";
    l.insertAdjacentHTML("afterbegin", MARK + '<span class="word"><b>OBA</b>' + tag + "</span>");
  });
})();
