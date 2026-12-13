const printResume = document.getElementById("print-resume");
if (printResume && typeof window.print === "function") {
  printResume.addEventListener("click", () => window.print());
  printResume.hidden = false;
}

// PDFs exported from a local preview still need public links for the reader.
const resumeURL = new URL(document.querySelector('link[rel="canonical"]').href);
if (location.origin !== resumeURL.origin) {
  const links = Array.from(document.querySelectorAll('.resume section a[href^="/"]'),
    link => [link, link.getAttribute("href")]);
  window.addEventListener("beforeprint", () => {
    for (const [link, path] of links) link.href = new URL(path, resumeURL).href;
  });
  window.addEventListener("afterprint", () => {
    for (const [link, path] of links) link.setAttribute("href", path);
  });
}
