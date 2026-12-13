// Light by day, dark after sunset, decided before the page paints.
// A manual switch sticks until the next part of the day.
(function () {
  try {
    var now = new Date(), m = now.getHours() * 60 + now.getMinutes();
    var sun = JSON.parse(localStorage.getItem("daybreak-sun") || "null") || { rise: 6 * 60, set: 18 * 60 };
    var part = m < sun.rise ? "night" : m < 12 * 60 ? "morning" : m < 17 * 60 ? "afternoon" : m < sun.set ? "afternoon" : "evening";
    var auto = (m >= sun.set || m < sun.rise) ? "dark" : "light";
    var o = JSON.parse(localStorage.getItem("daybreak-theme-override") || "null");
    var theme = o && o.part === part && o.date === now.toDateString() ? o.theme : auto;
    if (theme === "dark") document.documentElement.dataset.theme = "dark";
  } catch (e) {}
})();
