const categoryColors = ["#e56b4a", "#36978c", "#8a70b5", "#d39a3c", "#5f84b5"];
const places = [];
const categories = new Map();
const hongKong = [114.17, 22.345];
const hongKongBounds = [
  [113.83, 22.15],
  [114.44, 22.57],
];
const map = new maplibregl.Map({
  container: "map",
  style: "https://tiles.openfreemap.org/styles/positron",
  center: hongKong,
  zoom: 9.8,
  minZoom: 9.4,
  maxZoom: 18,
  maxBounds: hongKongBounds,
  attributionControl: false,
});

map.on("load", () => {
  const layerColors = {
    background: ["background-color", "#f7f3e8"],
    water: ["fill-color", "#c5e7ee"],
    park: ["fill-color", "#d4e9c8"],
    landcover_wood: ["fill-color", "#c5e0bb"],
    landuse_residential: ["fill-color", "#f2e6d1"],
    building: ["fill-color", "#f0cbb5"],
  };
  for (const [layerId, [property, color]] of Object.entries(layerColors)) {
    if (map.getLayer(layerId)) map.setPaintProperty(layerId, property, color);
  }
  if (map.getLayer("label_city")) {
    map.setFilter("label_city", [
      "==",
      ["coalesce", ["get", "name:latin"], ["get", "name_en"], ["get", "name"]],
      "Hong Kong",
    ]);
  }
  map.fitBounds(hongKongBounds, { padding: 18, maxZoom: 10.2, duration: 0 });
});

const markerById = new Map();
const visibleMarkerIds = new Set();
let activeRegion = "全部";
let activeCategory = "全部";
let selectedId = null;
let userLocation = null;
let userLocationMarker = null;

const list = document.querySelector("#place-list");
const count = document.querySelector("#place-count");
const searchInput = document.querySelector("#search-input");
const categoryFilter = document.querySelector("#category-filter");
const regionFilter = document.querySelector("#region-filter");
const storyCard = document.querySelector("#story-card");
const locationButton = document.querySelector("#locate-me");
const locationStatus = document.querySelector("#location-status");
const downloadPostButton = document.querySelector("#download-post");
const postDownloadStatus = document.querySelector("#post-download-status");
const instagramBackground = new Image();
instagramBackground.src = "./background.jpeg";
const sidebar = document.querySelector("#spot-sheet");
const sheetToggle = document.querySelector("#sheet-toggle");
const sheetContent = document.querySelector("#spot-sheet-content");
const sheetTitle = document.querySelector("#sheet-title");
const sheetCount = document.querySelector("#sheet-count");
const mobileSheetMedia = window.matchMedia("(max-width: 760px)");

function setSheetExpanded(expanded) {
  if (!mobileSheetMedia.matches) {
    sidebar.classList.remove("is-expanded");
    sheetContent.inert = false;
    sheetToggle.setAttribute("aria-expanded", "true");
    sheetToggle.setAttribute("aria-label", "地點清單");
    return;
  }

  sidebar.classList.toggle("is-expanded", expanded);
  sheetContent.inert = !expanded;
  sheetToggle.setAttribute("aria-expanded", String(expanded));
  sheetToggle.setAttribute("aria-label", expanded ? "收起地點清單" : "展開地點清單");
}

let sheetDragStartY = null;
let suppressSheetToggleClick = false;
sheetToggle.addEventListener("pointerdown", (event) => {
  if (!mobileSheetMedia.matches || event.button !== 0) return;
  sheetDragStartY = event.clientY;
  sheetToggle.setPointerCapture(event.pointerId);
});
sheetToggle.addEventListener("pointerup", (event) => {
  if (sheetDragStartY === null) return;
  const dragDistance = event.clientY - sheetDragStartY;
  sheetDragStartY = null;
  if (Math.abs(dragDistance) < 30) return;
  suppressSheetToggleClick = true;
  window.setTimeout(() => { suppressSheetToggleClick = false; }, 0);
  setSheetExpanded(dragDistance < 0);
});
sheetToggle.addEventListener("pointercancel", () => {
  sheetDragStartY = null;
});
sheetToggle.addEventListener("click", () => {
  if (suppressSheetToggleClick) {
    suppressSheetToggleClick = false;
    return;
  }
  if (mobileSheetMedia.matches) setSheetExpanded(!sidebar.classList.contains("is-expanded"));
});
mobileSheetMedia.addEventListener("change", () => setSheetExpanded(false));
setSheetExpanded(false);

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (quoted) {
      if (character === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"' && field.length === 0) {
      quoted = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && text[index + 1] === "\n") index += 1;
      row.push(field);
      if (row.some((value) => value.length > 0)) rows.push(row);
      row = [];
      field = "";
    } else {
      field += character;
    }
  }

  if (quoted) throw new Error("spots.csv contains an unclosed quoted field.");
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((value) => value.length > 0)) rows.push(row);
  }
  if (rows.length < 2) throw new Error("spots.csv has no spot rows.");

  const headers = rows[0].map((header, index) => index === 0 ? header.replace(/^\uFEFF/, "").trim() : header.trim());
  const requiredHeaders = ["id", "title", "place_name", "region", "latitude", "longitude", "category", "priority", "story"];
  for (const header of requiredHeaders) {
    if (!headers.includes(header)) throw new Error(`spots.csv is missing the required "${header}" column.`);
  }

  return rows.slice(1).map((values, index) => {
    const record = Object.fromEntries(headers.map((header, column) => [header, values[column] ?? ""]));
    const latitude = Number(record.latitude);
    const longitude = Number(record.longitude);
    const priority = Number(record.priority);
    if (!record.id || !record.title || !record.place_name || !record.region || !record.category || !record.story) {
      throw new Error(`spots.csv row ${index + 2} is missing a required value.`);
    }
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !Number.isFinite(priority)) {
      throw new Error(`spots.csv row ${index + 2} has an invalid coordinate or priority.`);
    }
    return { ...record, latitude, longitude, coordinates: [longitude, latitude], priority };
  });
}

function getCategory(name) {
  if (!categories.has(name)) {
    categories.set(name, { label: name, color: categoryColors[categories.size % categoryColors.length] });
  }
  return categories.get(name);
}

function addSpotMarker(place) {
  const category = getCategory(place.category);
  const markerElement = document.createElement("button");
  markerElement.type = "button";
  markerElement.className = `map-marker priority-${priorityLevel(place.priority)}`;
  markerElement.style.setProperty("--spot-color", category.color);
  markerElement.title = place.place_name;
  markerElement.setAttribute("aria-label", `${place.title}，${category.label}`);
  markerElement.innerHTML = '<span class="marker-center"></span>';
  const marker = new maplibregl.Marker({ element: markerElement, anchor: "center" })
    .setLngLat([place.longitude, place.latitude])
    .addTo(map);
  markerElement.addEventListener("click", () => selectPlace(place.id, { panTo: false }));
  markerById.set(place.id, marker);
  visibleMarkerIds.add(place.id);
}

function priorityLevel(priority) {
  if (priority >= 8) return 3;
  if (priority >= 4) return 2;
  return 1;
}

function priorityLabel(priority) {
  const level = priorityLevel(priority);
  return level === 3 ? "必睇" : level === 2 ? "推薦" : "一般";
}

function distanceInKm(from, to) {
  const radians = (degrees) => degrees * Math.PI / 180;
  const latitudeDifference = radians(to.latitude - from.latitude);
  const longitudeDifference = radians(to.longitude - from.longitude);
  const haversine =
    Math.sin(latitudeDifference / 2) ** 2 +
    Math.cos(radians(from.latitude)) *
    Math.cos(radians(to.latitude)) *
    Math.sin(longitudeDifference / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

function formatDistance(distanceKm) {
  if (distanceKm < 1) return `${Math.round(distanceKm * 1000)} 米`;
  return `${distanceKm.toFixed(1)} 公里`;
}

function wrapCanvasText(context, text, maxWidth) {
  const lines = [];
  for (const paragraph of String(text).split(/\r?\n/)) {
    let line = "";
    for (const character of Array.from(paragraph)) {
      if (line && context.measureText(line + character).width > maxWidth) {
        lines.push(line);
        line = character;
      } else {
        line += character;
      }
    }
    lines.push(line);
  }
  return lines;
}

function createInstagramPostCanvas(place, background) {
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1080;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not create a canvas rendering context.");

  context.drawImage(background, 0, 0, canvas.width, canvas.height);

  const borderInset = 46;
  context.strokeStyle = "#28231e";
  context.lineWidth = 2;
  context.strokeRect(
    borderInset,
    borderInset,
    canvas.width - borderInset * 2,
    canvas.height - borderInset * 2,
  );

  const textX = 132;
  const textWidth = 816;
  const font = '"PingFang HK", "PingFang TC", "PingFang SC", sans-serif';
  let titleFontSize = place.title.length > 12 ? 76 : 88;
  context.fillStyle = "#211f1c";
  context.font = `700 ${titleFontSize}px ${font}`;
  let titleLines = wrapCanvasText(context, place.title, textWidth);
  while (titleLines.length > 2 && titleFontSize > 56) {
    titleFontSize -= 4;
    context.font = `700 ${titleFontSize}px ${font}`;
    titleLines = wrapCanvasText(context, place.title, textWidth);
  }
  const titleLineHeight = Math.round(titleFontSize * 1.2);
  titleLines.forEach((line, index) => {
    context.fillText(line, textX, 300 + index * titleLineHeight);
  });

  context.fillStyle = "#29251f";
  context.font = `400 28px ${font}`;
  context.fillText(`(${place.category})`, textX, 455);

  context.fillStyle = "#746d62";
  context.font = `400 17px ${font}`;
  context.fillText("地點", textX, 515);
  context.fillStyle = "#38332d";
  context.font = `400 25px ${font}`;
  context.fillText(`${place.place_name} · ${place.region}`, textX, 551);

  context.fillStyle = "#746d62";
  context.font = `400 17px ${font}`;
  context.fillText("故事", textX, 635);
  context.fillStyle = "#28241f";
  let storyFontSize = 30;
  context.font = `400 ${storyFontSize}px ${font}`;
  let storyLines = wrapCanvasText(context, place.story, textWidth);
  while (storyLines.length > 6 && storyFontSize > 22) {
    storyFontSize -= 2;
    context.font = `400 ${storyFontSize}px ${font}`;
    storyLines = wrapCanvasText(context, place.story, textWidth);
  }
  const storyLineHeight = Math.round(storyFontSize * 1.45);
  storyLines.forEach((line, index) => {
    context.fillText(line, textX, 690 + index * storyLineHeight);
  });

  const badgeWidth = 340;
  const badgeHeight = 62;
  const badgeX = (canvas.width - badgeWidth) / 2;
  const badgeY = canvas.height - borderInset - badgeHeight / 2;
  context.drawImage(
    background,
    0,
    0,
    background.naturalWidth,
    background.naturalHeight,
    badgeX,
    badgeY,
    badgeWidth,
    badgeHeight,
  );
  context.strokeStyle = "#28231e";
  context.lineWidth = 2;
  context.strokeRect(badgeX, badgeY, badgeWidth, badgeHeight);
  context.fillStyle = "#28231e";
  context.font = `500 26px ${font}`;
  context.textAlign = "center";
  context.fillText("@hk.sidequest", canvas.width / 2, badgeY + 40);
  context.textAlign = "left";

  return canvas;
}

async function downloadInstagramPost() {
  const place = places.find((item) => item.id === selectedId);
  if (!place) {
    postDownloadStatus.textContent = "請先選擇一個地點。";
    return;
  }

  downloadPostButton.disabled = true;
  postDownloadStatus.textContent = "正在製作圖卡…";
  try {
    await instagramBackground.decode();
    await Promise.all([
      document.fonts.load('700 88px "PingFang HK"'),
      document.fonts.load('400 30px "PingFang HK"'),
      document.fonts.load('400 28px "PingFang HK"'),
    ]);
    const canvas = createInstagramPostCanvas(place, instagramBackground);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("Canvas did not produce a PNG image.");

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    const titleSlug = place.title
      .toLowerCase()
      .replace(/[^a-z0-9\u3400-\u9fff]+/g, "-")
      .replace(/^-|-$/g, "");
    link.download = `hk-sidequest-${titleSlug || "story"}.png`;
    link.setAttribute("aria-hidden", "true");
    link.style.position = "fixed";
    link.style.left = "-9999px";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    postDownloadStatus.textContent = "圖卡已下載，可以上傳到 Instagram。";
  } catch (error) {
    console.error("Unable to create Instagram post image:", error);
    postDownloadStatus.textContent = "圖卡製作失敗，請重試。";
  } finally {
    downloadPostButton.disabled = false;
  }
}

function populateFilters() {
  for (const place of places) getCategory(place.category);
  const districts = [...new Set(places.map((place) => place.region))].sort((a, b) => a.localeCompare(b, "zh-Hant"));
  for (const district of districts) {
    const option = document.createElement("option");
    option.value = district;
    option.textContent = district;
    regionFilter.append(option);
  }
  for (const categoryName of categories.keys()) {
    const option = document.createElement("option");
    option.value = categoryName;
    option.textContent = categoryName;
    categoryFilter.append(option);
  }
  for (const [name, category] of categories) {
    const item = document.createElement("span");
    item.className = "legend-item";
    const swatch = document.createElement("span");
    swatch.className = "legend-pin";
    swatch.style.backgroundColor = category.color;
    const label = document.createElement("span");
    label.textContent = name;
    item.append(swatch, label);
    document.querySelector("#map-legend-items").append(item);
  }
}

async function loadSpots() {
  const response = await fetch("./spots.csv");
  if (!response.ok) throw new Error(`Could not load spots.csv (HTTP ${response.status}).`);
  const csv = await response.text();
  places.push(...parseCsv(csv));
  populateFilters();
  for (const place of places) addSpotMarker(place);
  renderPlaces();
}

function getVisiblePlaces() {
  const query = searchInput.value.trim().toLocaleLowerCase("zh-Hant");
  const visiblePlaces = places.filter((place) => {
    const matchesRegion = activeRegion === "全部" || place.region === activeRegion;
    const matchesCategory = activeCategory === "全部" || place.category === activeCategory;
    const matchesSearch = !query || `${place.title} ${place.place_name} ${place.region} ${place.category} ${place.story}`.toLocaleLowerCase("zh-Hant").includes(query);
    return matchesRegion && matchesCategory && matchesSearch;
  });
  return visiblePlaces.sort((a, b) => {
    if (userLocation) {
      const distanceDifference = distanceInKm(userLocation, a) - distanceInKm(userLocation, b);
      if (distanceDifference !== 0) return distanceDifference;
    }
    return b.priority - a.priority || places.indexOf(a) - places.indexOf(b);
  });
}

function renderPlaces() {
  const visiblePlaces = getVisiblePlaces();
  const visibleIds = new Set(visiblePlaces.map((place) => place.id));
  for (const place of places) {
    const marker = markerById.get(place.id);
    if (visibleIds.has(place.id) && !visibleMarkerIds.has(place.id)) {
      marker.addTo(map);
      visibleMarkerIds.add(place.id);
    }
    if (!visibleIds.has(place.id) && visibleMarkerIds.has(place.id)) {
      marker.remove();
      visibleMarkerIds.delete(place.id);
    }
  }
  if (selectedId && !visibleIds.has(selectedId)) {
    selectedId = null;
    storyCard.hidden = true;
  }
  list.replaceChildren();
  count.textContent = String(visiblePlaces.length);
  const listHeading = userLocation ? "離你最近" : "附近有咩料";
  document.querySelector(".list-heading > span:first-child").textContent = listHeading;
  sheetTitle.textContent = listHeading;
  sheetCount.textContent = `${visiblePlaces.length} 個位置`;

  for (const [index, place] of visiblePlaces.entries()) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `place-item${selectedId === place.id ? " is-selected" : ""}`;
    const distance = userLocation ? distanceInKm(userLocation, place) : null;
    const distanceDescription = distance === null ? "" : `，距離 ${formatDistance(distance)}`;
    button.setAttribute("aria-label", `${place.title}，${place.place_name}，${place.region}，${place.category}，${priorityLabel(place.priority)}${distanceDescription}`);
    const number = document.createElement("span");
    number.className = "place-index";
    number.textContent = String(index + 1).padStart(2, "0");
    const copy = document.createElement("span");
    copy.className = "place-copy";
    const title = document.createElement("span");
    title.className = "place-name";
    title.textContent = place.title;
    const meta = document.createElement("span");
    meta.className = "place-meta";
    meta.textContent = `${place.place_name} · ${place.region} · ${place.category}`;
    copy.append(title, meta);
    const priority = document.createElement("span");
    priority.className = `priority-badge priority-${priorityLevel(place.priority)}`;
    priority.textContent = priorityLabel(place.priority);
    if (userLocation) {
      const distanceBadge = document.createElement("span");
      distanceBadge.className = "distance-badge";
      distanceBadge.textContent = formatDistance(distance);
      button.append(number, copy, priority, distanceBadge);
    } else {
      button.append(number, copy, priority);
    }
    const arrow = document.createElement("span");
    arrow.className = "place-arrow";
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = "↗";
    button.append(arrow);
    button.addEventListener("click", () => selectPlace(place.id));
    list.append(button);
  }

  if (visiblePlaces.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty-state";
    empty.textContent = "找不到這個地方，試試其他關鍵字。";
    list.append(empty);
  }
}

function locateUser() {
  if (!window.isSecureContext) {
    locationStatus.textContent = "定位需要 HTTPS 或 localhost。";
    return;
  }
  if (!navigator.geolocation) {
    locationStatus.textContent = "此瀏覽器不支援定位功能。";
    return;
  }

  locationButton.disabled = true;
  locationStatus.textContent = "正在搵你位置…";
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      userLocation = { latitude: coords.latitude, longitude: coords.longitude };
      if (!userLocationMarker) {
        const markerElement = document.createElement("div");
        markerElement.className = "user-location-marker";
        markerElement.setAttribute("role", "img");
        markerElement.setAttribute("aria-label", "你在此");
        const label = document.createElement("span");
        label.className = "user-location-label";
        label.textContent = "你在此";
        const dot = document.createElement("span");
        dot.className = "user-location-dot";
        markerElement.append(label, dot);
        userLocationMarker = new maplibregl.Marker({ element: markerElement, anchor: "bottom" });
      }
      userLocationMarker.setLngLat([userLocation.longitude, userLocation.latitude]).addTo(map);
      locationButton.querySelector("span").textContent = "更新位置";
      locationStatus.textContent = "已定位，按直線距離排序";
      renderPlaces();
      setSheetExpanded(false);
      map.flyTo({
        center: [userLocation.longitude, userLocation.latitude],
        zoom: Math.max(map.getZoom(), 13),
        duration: 700,
      });
      locationButton.disabled = false;
    },
    (error) => {
      const messages = {
        [GeolocationPositionError.PERMISSION_DENIED]: "未獲位置權限，請在瀏覽器設定允許後再試。",
        [GeolocationPositionError.POSITION_UNAVAILABLE]: "暫時無法取得位置，請稍後再試。",
        [GeolocationPositionError.TIMEOUT]: "定位逾時，請再試一次。",
      };
      locationStatus.textContent = messages[error.code] ?? "定位失敗，請稍後再試。";
      locationButton.disabled = false;
    },
    { enableHighAccuracy: false, maximumAge: 30000, timeout: 12000 },
  );
}

function selectPlace(id, { panTo = true } = {}) {
  const place = places.find((item) => item.id === id);
  if (!place) return;

  selectedId = id;
  const category = getCategory(place.category);
  document.querySelector("#story-title").textContent = place.title;
  document.querySelector("#story-area").textContent = `${place.place_name} · ${place.region}`;
  document.querySelector("#story-category").textContent = category.label;
  document.querySelector(".story-kicker-dot").style.backgroundColor = category.color;
  document.querySelector("#story-number").textContent = place.id;
  document.querySelector("#story-message").textContent = place.story;
  postDownloadStatus.textContent = "";
  storyCard.hidden = false;
  renderPlaces();
  setSheetExpanded(false);

  if (panTo) {
    map.flyTo({ center: place.coordinates, zoom: Math.max(map.getZoom(), 14), duration: 700 });
  }
}

regionFilter.addEventListener("change", () => {
  activeRegion = regionFilter.value;
  renderPlaces();
});
categoryFilter.addEventListener("change", () => {
  activeCategory = categoryFilter.value;
  renderPlaces();
});
locationButton.addEventListener("click", locateUser);
searchInput.addEventListener("input", renderPlaces);
document.querySelector("#zoom-in").addEventListener("click", () => map.zoomIn());
document.querySelector("#zoom-out").addEventListener("click", () => map.zoomOut());
document.querySelector("#reset-map").addEventListener("click", () => {
  map.fitBounds(hongKongBounds, { padding: 18, maxZoom: 10.2, duration: 700 });
  selectedId = null;
  storyCard.hidden = true;
  renderPlaces();
});
document.querySelector("#story-close").addEventListener("click", () => {
  storyCard.hidden = true;
  selectedId = null;
  renderPlaces();
});
downloadPostButton.addEventListener("click", downloadInstagramPost);

const aboutDialog = document.querySelector("#about-dialog");
document.querySelector("#about-button").addEventListener("click", () => aboutDialog.showModal());
document.querySelector("#dialog-close").addEventListener("click", () => aboutDialog.close());
aboutDialog.addEventListener("click", (event) => {
  if (event.target === aboutDialog) aboutDialog.close();
});

document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    searchInput.focus();
  }
  if (event.key === "Escape" && !aboutDialog.open) {
    storyCard.hidden = true;
    selectedId = null;
    renderPlaces();
  }
});

loadSpots().catch((error) => {
  console.error("Unable to load spot data:", error);
  list.replaceChildren();
  const message = document.createElement("p");
  message.className = "empty-state";
  message.textContent = "地點資料載入失敗，請確認 spots.csv 存在，並透過本機網站伺服器開啟。";
  list.append(message);
  count.textContent = "—";
});
