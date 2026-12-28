// Content scripts can't see the tab's address from embedded frames, nor its zoom.
browser.runtime.onMessage.addListener(async (message, { tab }) => {
  if (message === "tab") return { url: tab.url, zoom: await browser.tabs.getZoom(tab.id) };
});
