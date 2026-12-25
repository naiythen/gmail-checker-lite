// Runs in <head>, before anything is drawn, so a chosen theme never flashes the other one first. localStorage because it can be read at once.
const getTheme = () => localStorage.getItem("theme") || "system";
function setTheme(t) {
  localStorage.setItem("theme", t);
  document.documentElement.dataset.theme = t;
}
document.documentElement.dataset.theme = getTheme();
