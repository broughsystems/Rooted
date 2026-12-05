// Runs in <head> before first paint so the popup is laid out at its final size
// from the very first frame (Firefox sizes the popup from that first layout).
if (location.search.includes("popup")) document.documentElement.classList.add("popup");
if (/Android/i.test(navigator.userAgent)) document.documentElement.classList.add("mobile");
