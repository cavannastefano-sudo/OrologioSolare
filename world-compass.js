const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const STANDARD_REFRACTION_ELEV_DEG = -0.833;
const COMPASS_BODY_RADIUS = 27;
const MAP_BODY_SIZE = 32;

function readStorage(key) {
    if (typeof safeGetStorage === 'function') return safeGetStorage(key);
    try { return localStorage.getItem(key); } catch (e) { return null; }
}

function writeStorage(key, val) {
    if (typeof safeSetStorage === 'function') {
        safeSetStorage(key, val);
        return;
    }
    try { localStorage.setItem(key, String(val)); } catch (e) {}
}

function readActiveDate() {
    if (typeof getActiveDate === 'function') return getActiveDate();
    return new Date();
}

function readLat() {
    return (typeof currentLat === 'number' && !Number.isNaN(currentLat)) ? currentLat : 45.0526;
}

function readLon() {
    return (typeof currentLon === 'number' && !Number.isNaN(currentLon)) ? currentLon : 9.6930;
}

function isSunLayerOn() {
    return (typeof showSun !== 'undefined') ? Boolean(showSun) : false;
}

const savedMoonCompass = readStorage('sunclock_moon_compass');
let showMoonCompassAndBand = savedMoonCompass === null ? true : (savedMoonCompass === 'true');
let compassReplacesMap = readStorage('sunclock_compass_replaces_map') === 'true';

function normalizeCompassThemeKey(rawTheme) {
    if (rawTheme === 'screen' || rawTheme === 'aqua') return rawTheme;
    if (rawTheme === 'dynamic') return 'screen';
    return 'classic';
}

let blueCompassTheme = normalizeCompassThemeKey(readStorage('sunclock_blue_compass_theme'));

const POLE_COLOR_PALETTE = {
    red:    { fill: '#ff1e38', shaft: '#fca5a5', border: '#ffffff' },
    gold:   { fill: '#fbbf24', shaft: '#fef08a', border: '#0f172a' },
    white:  { fill: '#f8fafc', shaft: '#e2e8f0', border: '#0f172a' },
    cyan:   { fill: '#38bdf8', shaft: '#bae6fd', border: '#0f172a' },
    green:  { fill: '#22c55e', shaft: '#bbf7d0', border: '#0f172a' },
    violet: { fill: '#a855f7', shaft: '#e9d5ff', border: '#ffffff' }
};

const BUILTIN_THEME_DEFAULT_POLE_COLORS = {
    classic: 'red',
    screen: 'gold',
    aqua: 'cyan'
};

function loadThemeDefaultPoleColors() {
    const base = { ...BUILTIN_THEME_DEFAULT_POLE_COLORS };
    const raw = readStorage('sunclock_theme_default_pole_colors');
    if (raw) {
        try {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
                ['classic', 'screen', 'aqua'].forEach((tKey) => {
                    const cVal = parsed[tKey];
                    if (cVal && POLE_COLOR_PALETTE[cVal]) base[tKey] = cVal;
                });
            }
        } catch (e) {}
    }
    return base;
}

let themeDefaultPoleColors = loadThemeDefaultPoleColors();

function getThemeDefaultPoleColor(themeKey = blueCompassTheme) {
    const normKey = normalizeCompassThemeKey(themeKey);
    const c = themeDefaultPoleColors[normKey] || BUILTIN_THEME_DEFAULT_POLE_COLORS[normKey] || 'red';
    return POLE_COLOR_PALETTE[c] ? c : 'red';
}

const savedPoleColor = readStorage('sunclock_pole_color');
let poleColorKey = (savedPoleColor && POLE_COLOR_PALETTE[savedPoleColor])
    ? savedPoleColor
    : getThemeDefaultPoleColor(blueCompassTheme);

function getPolePalette() {
    return POLE_COLOR_PALETTE[poleColorKey] || POLE_COLOR_PALETTE.red;
}

const savedPoleHeight = parseFloat(readStorage('sunclock_pole_height_m'));
let poleHeightMeters = (!Number.isNaN(savedPoleHeight) && savedPoleHeight >= 1 && savedPoleHeight <= 100)
    ? savedPoleHeight
    : 20.0;

const realMoonImage = new Image();
realMoonImage.src = 'luna.jpg';
realMoonImage.onload = () => {
    try { applySunAndCompassState(); } catch (e) {}
};

function floorToMinuteMs(dateObj) {
    if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) return null;
    return Math.floor(dateObj.getTime() / 60000) * 60000;
}

function toMinuteOfDayLocal(dateObj, lat, lon) {
    if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) return null;
    const stdOffset = typeof getPreciseStandardTimezone === 'function' ? getPreciseStandardTimezone(lat, lon) : Math.round(lon / 15);
    const dstActive = typeof getCurrentDstStateForCoords === 'function' ? getCurrentDstStateForCoords(lat, lon, dateObj) : false;
    const effOffset = stdOffset + (dstActive ? 1 : 0);
    const shifted = new Date(dateObj.getTime() + effOffset * 3600000);
    return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
}

function getDayOfYearUTC(date) {
    const start = Date.UTC(date.getUTCFullYear(), 0, 0);
    const current = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
    return (current - start) / 86400000;
}

function getSolarDeclinationAndEqTime(fractionalDayOfYear) {
    const gamma = (2 * Math.PI / 365) * (fractionalDayOfYear - 1);
    const eqTime = 229.18 * (
        0.000075 +
        0.001868 * Math.cos(gamma) -
        0.032077 * Math.sin(gamma) -
        0.014615 * Math.cos(2 * gamma) -
        0.040849 * Math.sin(2 * gamma)
    );
    const decl =
        0.006918 -
        0.399912 * Math.cos(gamma) +
        0.070257 * Math.sin(gamma) -
        0.006758 * Math.cos(2 * gamma) +
        0.000907 * Math.sin(2 * gamma) -
        0.002697 * Math.cos(3 * gamma) +
        0.00148 * Math.sin(3 * gamma);
    return { decl, eqTime };
}

function computeBodyFromHourAngle(latRad, declRad, haRad) {
    const cosZenith = Math.max(-1, Math.min(1,
        Math.sin(latRad) * Math.sin(declRad) +
        Math.cos(latRad) * Math.cos(declRad) * Math.cos(haRad)
    ));
    const zenithRad = Math.acos(cosZenith);
    const elevationDeg = 90 - zenithRad * RAD2DEG;

    const sinZenith = Math.sin(zenithRad);
    let azimuthDeg = 180;
    if (sinZenith > 1e-6 && Math.cos(latRad) > 1e-6) {
        const cosAz = Math.max(-1, Math.min(1,
            (Math.sin(latRad) * cosZenith - Math.sin(declRad)) /
            (Math.cos(latRad) * sinZenith)
        ));
        const azAbs = Math.acos(cosAz) * RAD2DEG;
        azimuthDeg = haRad > 0 ? (180 + azAbs) % 360 : (540 - azAbs) % 360;
    } else if (Math.cos(latRad) <= 1e-6) {
        azimuthDeg = latRad >= 0
            ? ((haRad * RAD2DEG + 180) % 360 + 360) % 360
            : ((180 - haRad * RAD2DEG) % 360 + 360) % 360;
    }

    return { azimuthDeg, elevationDeg, isUp: elevationDeg > STANDARD_REFRACTION_ELEV_DEG };
}

function computeSunFromHourAngle(latRad, decl, haRad) {
    return computeBodyFromHourAngle(latRad, decl, haRad);
}

function computeSolarPositionForUtcHours(lat, lon, utcHours, dayOfYear) {
    const { decl, eqTime } = getSolarDeclinationAndEqTime(dayOfYear + (utcHours - 12) / 24);
    const latRad = Math.max(-89.99, Math.min(89.99, lat)) * DEG2RAD;
    const timeOffsetMin = eqTime + 4 * lon;
    const trueSolarTimeMin = ((utcHours * 60 + timeOffsetMin) % 1440 + 1440) % 1440;
    const haDeg = trueSolarTimeMin / 4 - 180;
    return computeSunFromHourAngle(latRad, decl, haDeg * DEG2RAD);
}

function computeSolarPosition(lat, lon, date) {
    const sc = window.SunCalc;
    if (sc && typeof sc.getPosition === 'function') {
        try {
            const pos = sc.getPosition(date, lat, lon);
            if (pos && typeof pos.azimuth === 'number' && typeof pos.altitude === 'number') {
                const azimuthDeg = ((180 + pos.azimuth * RAD2DEG) % 360 + 360) % 360;
                const elevationDeg = pos.altitude * RAD2DEG;
                return { azimuthDeg, elevationDeg, isUp: elevationDeg > STANDARD_REFRACTION_ELEV_DEG };
            }
        } catch (e) {}
    }
    const n = getDayOfYearUTC(date);
    const utcHours = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600 + date.getUTCMilliseconds() / 3600000;
    return computeSolarPositionForUtcHours(lat, lon, utcHours, n);
}

function getExactDaylightTimestamps(lat, lon, activeDate) {
    if (window.SunCalc && typeof window.SunCalc.getTimes === 'function') {
        const stdOffset = typeof getPreciseStandardTimezone === 'function' ? getPreciseStandardTimezone(lat, lon) : Math.round(lon / 15);
        const dstApprox = typeof getCurrentDstStateForCoords === 'function' ? getCurrentDstStateForCoords(lat, lon, activeDate) : false;
        const effOffset = stdOffset + (dstApprox ? 1 : 0);
        const shifted = new Date(activeDate.getTime() + effOffset * 3600000);
        const noonLocalAsUtc = new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate(), 12, 0, 0));
        const noonRef = new Date(noonLocalAsUtc.getTime() - effOffset * 3600000);
        const times = window.SunCalc.getTimes(noonRef, lat, lon);
        if (times && times.sunrise && times.sunset && !Number.isNaN(times.sunrise.getTime()) && !Number.isNaN(times.sunset.getTime())) {
            return { riseMinMs: floorToMinuteMs(times.sunrise), setMinMs: floorToMinuteMs(times.sunset) };
        }
    }
    return null;
}

function isSunDayAtExactMinute(lat, lon, activeDate, fallbackSun) {
    const nowMinMs = floorToMinuteMs(activeDate);
    const exactTs = getExactDaylightTimestamps(lat, lon, activeDate);
    if (nowMinMs !== null && exactTs && exactTs.riseMinMs !== null && exactTs.setMinMs !== null) {
        return nowMinMs >= exactTs.riseMinMs && nowMinMs <= exactTs.setMinMs;
    }
    return Boolean(fallbackSun && fallbackSun.isUp);
}

function shouldCastPoleShadowAtExactMinute(lat, lon, activeDate, sunPos) {
    if (!sunPos) return false;
    return isSunDayAtExactMinute(lat, lon, activeDate, sunPos);
}

function getShadowElevationDeg(sunPos) {
    if (!sunPos || typeof sunPos.elevationDeg !== 'number' || Number.isNaN(sunPos.elevationDeg)) return 0.5;
    return Math.max(0.5, sunPos.elevationDeg + Math.abs(STANDARD_REFRACTION_ELEV_DEG));
}

function isMoonDayAtExactMinute(lat, lon, activeDate, fallbackMoon) {
    const nowMin = toMinuteOfDayLocal(activeDate, lat, lon);
    if (nowMin === null || !window.SunCalc || typeof window.SunCalc.getMoonTimes !== 'function') {
        return Boolean(fallbackMoon && fallbackMoon.isUp);
    }
    const mTimes = window.SunCalc.getMoonTimes(activeDate, lat, lon, false);
    if (!mTimes) return Boolean(fallbackMoon && fallbackMoon.isUp);
    if (mTimes.alwaysUp) return true;
    if (mTimes.alwaysDown) return false;
    const riseMin = mTimes.rise ? toMinuteOfDayLocal(mTimes.rise, lat, lon) : null;
    const setMin = mTimes.set ? toMinuteOfDayLocal(mTimes.set, lat, lon) : null;
    if (riseMin !== null && setMin !== null) {
        return riseMin <= setMin ? (nowMin >= riseMin && nowMin <= setMin) : (nowMin >= riseMin || nowMin <= setMin);
    }
    return Boolean(fallbackMoon && fallbackMoon.isUp);
}

function clamp01(v) { return Math.max(0, Math.min(1, v)); }
function lerp(a, b, t) { return a + (b - a) * t; }

function mixHex(hexDay, hexNight, nightFactor) {
    const t = clamp01(nightFactor);
    const d = parseInt(hexDay.replace('#', ''), 16);
    const n = parseInt(hexNight.replace('#', ''), 16);
    return `rgb(${Math.round(lerp((d >> 16) & 255, (n >> 16) & 255, t))}, ${Math.round(lerp((d >> 8) & 255, (n >> 8) & 255, t))}, ${Math.round(lerp(d & 255, n & 255, t))})`;
}

function mixRgba(rgbDay, rgbaNight, nightFactor) {
    const t = clamp01(nightFactor);
    return `rgba(${Math.round(lerp(rgbDay[0], rgbaNight[0], t))}, ${Math.round(lerp(rgbDay[1], rgbaNight[1], t))}, ${Math.round(lerp(rgbDay[2], rgbaNight[2], t))}, ${lerp(rgbDay[3], rgbaNight[3], t).toFixed(3)})`;
}

function getNightFactor(sunElevationDeg) {
    if (typeof sunElevationDeg !== 'number' || Number.isNaN(sunElevationDeg)) return 1;
    return clamp01((6 - sunElevationDeg) / 12);
}

function formatEventHHMMForCoords(eventDate, lat, lon, fallbackOffsetHours) {
    if (!(eventDate instanceof Date) || Number.isNaN(eventDate.getTime())) return '--:--';
    const eventOffset = typeof getLocalOffsetHoursForMap === 'function' ? getLocalOffsetHoursForMap(lat, lon, eventDate) : fallbackOffsetHours;
    const effOffset = (typeof eventOffset === 'number' && !Number.isNaN(eventOffset)) ? eventOffset : fallbackOffsetHours;
    const shifted = new Date(eventDate.getTime() + effOffset * 3600000);
    return `${String(shifted.getUTCHours()).padStart(2, '0')}:${String(shifted.getUTCMinutes()).padStart(2, '0')}`;
}

function getSunriseSunsetTimesLocal(lat, lon, activeDate) {
    const stdOffset = typeof getPreciseStandardTimezone === 'function' ? getPreciseStandardTimezone(lat, lon) : Math.round(lon / 15);
    const dstActive = typeof getCurrentDstStateForCoords === 'function' ? getCurrentDstStateForCoords(lat, lon, activeDate) : false;
    const offsetHours = stdOffset + (dstActive ? 1 : 0);
    if (window.SunCalc && typeof window.SunCalc.getTimes === 'function') {
        const shifted = new Date(activeDate.getTime() + offsetHours * 3600000);
        const noonLocalAsUtc = new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate(), 12, 0, 0));
        const noonRef = new Date(noonLocalAsUtc.getTime() - offsetHours * 3600000);
        const times = window.SunCalc.getTimes(noonRef, lat, lon);
        if (times && times.sunrise && times.sunset && !Number.isNaN(times.sunrise.getTime()) && !Number.isNaN(times.sunset.getTime())) {
            return {
                sunriseStr: formatEventHHMMForCoords(times.sunrise, lat, lon, offsetHours),
                sunsetStr: formatEventHHMMForCoords(times.sunset, lat, lon, offsetHours),
                dstActive
            };
        }
    }
    return null;
}

function getSunriseSunsetAzimuths(lat, decl) {
    const latRad = Math.max(-89.99, Math.min(89.99, lat)) * DEG2RAD;
    const sinRefr = Math.sin(STANDARD_REFRACTION_ELEV_DEG * DEG2RAD);
    const cosHa = (sinRefr - Math.sin(latRad) * Math.sin(decl)) / (Math.cos(latRad) * Math.cos(decl));
    if (cosHa > 1 || cosHa < -1) return null;
    const haMax = Math.acos(cosHa);
    return {
        sunriseAz: computeSunFromHourAngle(latRad, decl, -haMax).azimuthDeg,
        sunsetAz: computeSunFromHourAngle(latRad, decl, haMax).azimuthDeg
    };
}

function updateStageCornerRiseSetBadges(show, riseSetTimes) {
    const leftEl = document.getElementById('stage-sunrise-badge');
    const rightEl = document.getElementById('stage-sunset-badge');
    if (!leftEl || !rightEl) return;
    if (!show || !riseSetTimes) {
        leftEl.style.display = 'none';
        rightEl.style.display = 'none';
        return;
    }
    leftEl.textContent = `🌅 ${riseSetTimes.sunriseStr}`;
    rightEl.textContent = `🌇 ${riseSetTimes.sunsetStr}`;
    leftEl.style.display = 'block';
    rightEl.style.display = 'block';
}

function syncMoonCompassCheckbox() {
    const cb = document.getElementById('toggle-moon-compass');
    if (cb) cb.checked = Boolean(showMoonCompassAndBand);
}

function onMoonCompassToggle(checked) {
    showMoonCompassAndBand = Boolean(checked);
    writeStorage('sunclock_moon_compass', String(showMoonCompassAndBand));
    syncMoonCompassCheckbox();
    applySunAndCompassState();
}

function syncCompassReplacesMapCheckbox() {
    const cb = document.getElementById('toggle-compass-replaces-map');
    if (cb) cb.checked = Boolean(compassReplacesMap);
}

function onCompassReplacesMapToggle(checked) {
    compassReplacesMap = Boolean(checked);
    writeStorage('sunclock_compass_replaces_map', String(compassReplacesMap));
    syncCompassReplacesMapCheckbox();
    applySunAndCompassState();
}

function isCompassActiveNow() {
    return Boolean(isSunLayerOn() && compassReplacesMap);
}

function syncCompassThemeSelect() {
    const sel = document.getElementById('compass-theme-select');
    const box = document.getElementById('menu-compass-theme-box');
    const unlocked = isCompassActiveNow();
    blueCompassTheme = normalizeCompassThemeKey(blueCompassTheme);
    if (sel) {
        sel.value = blueCompassTheme;
        sel.disabled = !unlocked;
    }
    if (box) {
        box.classList.toggle('disabled', !unlocked);
    }
}

function onCompassThemeChange(val) {
    if (!isCompassActiveNow()) {
        syncCompassThemeSelect();
        return;
    }
    blueCompassTheme = normalizeCompassThemeKey(val);
    writeStorage('sunclock_blue_compass_theme', blueCompassTheme);
    poleColorKey = getThemeDefaultPoleColor(blueCompassTheme);
    writeStorage('sunclock_pole_color', poleColorKey);
    syncCompassThemeSelect();
    applySunAndCompassState();
}

function formatShadowMetersText(meters) {
    if (meters === null || typeof meters === 'undefined' || Number.isNaN(meters)) return '--';
    if (meters <= 0) return 'Notte';
    return meters >= 1000 ? `${(meters / 1000).toFixed(2)} km` : `${meters.toFixed(1)} m`;
}

function syncPoleControlsState() {
    syncCompassThemeSelect();
    syncCompassReplacesMapCheckbox();
    syncMoonCompassCheckbox();
    const sunActive = isSunLayerOn();
    const box = document.getElementById('menu-pole-box');
    const slider = document.getElementById('pole-height-slider');
    const valEl = document.getElementById('pole-height-val');
    const winEl = document.getElementById('pole-daylight-window');
    const hintEl = document.getElementById('menu-pole-hint');

    if (valEl) valEl.textContent = `${poleHeightMeters.toFixed(1)}m`;
    if (slider) {
        slider.value = String(poleHeightMeters);
        slider.disabled = !sunActive;
    }
    if (box) box.classList.toggle('disabled', !sunActive);
    if (winEl) {
        const rs = getSunriseSunsetTimesLocal(readLat(), readLon(), readActiveDate());
        winEl.textContent = rs
            ? `🌅 Alba: ${rs.sunriseStr} • 🌇 Tramonto: ${rs.sunsetStr} (ombra al minuto)`
            : '🌅 Alba/Tramonto: --:-- • --:--';
    }
    if (hintEl) {
        hintEl.innerHTML = sunActive
            ? "Regola l'altezza del pilastro centrale: l'ombra è attiva dal minuto dell'alba al minuto del tramonto."
            : 'Attiva il tasto <strong>Sole</strong> per selezionare l\'altezza del pilastro e l\'ombra.';
    }
}

function onPoleHeightChange(val) {
    if (!isSunLayerOn()) {
        syncPoleControlsState();
        return;
    }
    const num = parseFloat(val);
    if (Number.isNaN(num) || num <= 0) return;
    poleHeightMeters = num;
    writeStorage('sunclock_pole_height_m', String(poleHeightMeters));
    syncPoleControlsState();
    applySunAndCompassState();
}

function getMoonIlluminationForDate(date) {
    const sc = window.SunCalc;
    if (sc && typeof sc.getMoonIllumination === 'function') {
        try {
            const ill = sc.getMoonIllumination(date);
            if (ill && typeof ill.phase === 'number') return ill;
        } catch (e) {}
    }
    const synodicMonth = 29.53058867;
    const daysSinceNew = ((date.getTime() - Date.UTC(2000, 0, 6, 18, 14, 0)) / 86400000) % synodicMonth;
    const phase = ((daysSinceNew / synodicMonth) + 1) % 1;
    return { phase, fraction: (1 - Math.cos(phase * Math.PI * 2)) / 2 };
}

function getSublunarPoint(date) {
    const daysSinceJ2000 = (date.getTime() - Date.UTC(2000, 0, 1, 12, 0, 0)) / 86400000;
    const L = ((218.316 + 13.176396 * daysSinceJ2000) % 360 + 360) % 360;
    const M = ((134.963 + 13.064993 * daysSinceJ2000) % 360 + 360) % 360;
    const F = ((93.272 + 13.229350 * daysSinceJ2000) % 360 + 360) % 360;
    const lonEclRad = (L + 6.289 * Math.sin(M * DEG2RAD) - 1.274 * Math.sin((2 * L - M) * DEG2RAD) + 0.658 * Math.sin(2 * L * DEG2RAD)) * DEG2RAD;
    const latEclRad = 5.128 * Math.sin(F * DEG2RAD) * DEG2RAD;
    const obliquityRad = 23.439 * DEG2RAD;
    const sinDec = Math.sin(latEclRad) * Math.cos(obliquityRad) + Math.cos(latEclRad) * Math.sin(obliquityRad) * Math.sin(lonEclRad);
    const decRad = Math.asin(Math.max(-1, Math.min(1, sinDec)));
    const y = Math.sin(lonEclRad) * Math.cos(obliquityRad) - Math.tan(latEclRad) * Math.sin(obliquityRad);
    const x = Math.cos(lonEclRad);
    const raDeg = ((Math.atan2(y, x) * RAD2DEG) % 360 + 360) % 360;
    const gmstDeg = ((280.46061837 + 360.98564736629 * daysSinceJ2000) % 360 + 360) % 360;
    const moonLon = ((raDeg - gmstDeg + 540) % 360) - 180;
    const moonLat = Math.max(-84.5, Math.min(84.5, decRad * RAD2DEG));
    return { lat: moonLat, lon: moonLon, decRad, raDeg, gmstDeg };
}

function computeLunarPositionAtDate(lat, lon, date) {
    const sc = window.SunCalc;
    if (sc && typeof sc.getMoonPosition === 'function') {
        try {
            const moon = sc.getMoonPosition(date, lat, lon);
            if (moon && typeof moon.azimuth === 'number' && typeof moon.altitude === 'number') {
                return {
                    azimuthDeg: ((180 + moon.azimuth * RAD2DEG) % 360 + 360) % 360,
                    elevationDeg: moon.altitude * RAD2DEG,
                    isUp: moon.altitude > 0
                };
            }
        } catch (e) {}
    }
    const sub = getSublunarPoint(date);
    const localSiderealDeg = ((sub.gmstDeg + lon) % 360 + 360) % 360;
    const haDeg = ((localSiderealDeg - sub.raDeg + 540) % 360) - 180;
    return computeBodyFromHourAngle(Math.max(-89.99, Math.min(89.99, lat)) * DEG2RAD, sub.decRad, haDeg * DEG2RAD);
}

function drawRealisticSunOnCanvas(ctx, cxCenter, cyCenter, r = COMPASS_BODY_RADIUS, isUp = true) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cxCenter, cyCenter, r, 0, Math.PI * 2);
    ctx.clip();
    const grad = ctx.createRadialGradient(cxCenter - r * 0.25, cyCenter - r * 0.25, 1, cxCenter, cyCenter, r);
    if (isUp) {
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.25, '#fef08a');
        grad.addColorStop(0.6, '#f59e0b');
        grad.addColorStop(1, '#c2410c');
    } else {
        grad.addColorStop(0, '#991b1b');
        grad.addColorStop(0.7, '#450a0a');
        grad.addColorStop(1, '#1c1917');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(cxCenter - r - 2, cyCenter - r - 2, (r + 2) * 2, (r + 2) * 2);
    ctx.restore();

    ctx.strokeStyle = isUp ? 'rgba(254, 240, 138, 0.92)' : 'rgba(252, 165, 165, 0.72)';
    ctx.lineWidth = Math.max(1.5, r * 0.11);
    ctx.beginPath();
    ctx.arc(cxCenter, cyCenter, r, 0, Math.PI * 2);
    ctx.stroke();
}

function drawRealisticMoonOnCanvas(ctx, cxCenter, cyCenter, r = COMPASS_BODY_RADIUS, illumination, isUp = true) {
    const tau = Math.PI * 2;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cxCenter, cyCenter, r, 0, tau);
    ctx.clip();

    if (realMoonImage.complete && realMoonImage.naturalWidth !== 0) {
        const zoomFactor = 1.55;
        const drawSize = r * 2 * zoomFactor;
        const offset = (drawSize - r * 2) / 2;
        ctx.drawImage(realMoonImage, cxCenter - r - offset, cyCenter - r - offset, drawSize, drawSize);
    } else {
        const bgGrad = ctx.createRadialGradient(cxCenter - r * 0.3, cyCenter - r * 0.3, r * 0.1, cxCenter, cyCenter, r);
        bgGrad.addColorStop(0, '#f8fafc');
        bgGrad.addColorStop(0.6, '#cbd5e1');
        bgGrad.addColorStop(1, '#475569');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(cxCenter - r - 2, cyCenter - r - 2, (r + 2) * 2, (r + 2) * 2);
    }

    if (illumination && typeof illumination.phase === 'number') {
        const phase = illumination.phase;
        const d = r * Math.cos(phase * tau);
        const isWaxing = phase <= 0.5;
        ctx.fillStyle = isUp ? 'rgba(0, 0, 0, 0.86)' : 'rgba(15, 23, 42, 0.88)';
        ctx.beginPath();
        ctx.arc(cxCenter, cyCenter, r, -Math.PI / 2, Math.PI / 2, isWaxing);
        ctx.ellipse(cxCenter, cyCenter, Math.abs(d), r, 0, Math.PI / 2, -Math.PI / 2, (d >= 0) === isWaxing);
        ctx.closePath();
        ctx.fill();
    }
    ctx.restore();

    ctx.strokeStyle = isUp ? 'rgba(255, 255, 255, 0.85)' : 'rgba(148, 163, 184, 0.72)';
    ctx.lineWidth = Math.max(1.5, r * 0.11);
    ctx.beginPath();
    ctx.arc(cxCenter, cyCenter, r, 0, tau);
    ctx.stroke();
}

function drawCompassViewLayer() {
    const canvas = document.getElementById('compass-view-canvas');
    const layerEl = document.getElementById('compass-view-layer');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const lat = readLat();
    const lon = readLon();
    const activeDate = readActiveDate();

    const layerW = (layerEl && layerEl.clientWidth) ? layerEl.clientWidth : (window.innerWidth || 400);
    const layerH = (layerEl && layerEl.clientHeight) ? layerEl.clientHeight : (window.innerHeight || 400);
    const squarePx = Math.max(240, Math.round(Math.min(layerW, layerH)));

    canvas.style.width = `${squarePx}px`;
    canvas.style.height = `${squarePx}px`;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetBufferPx = Math.round(squarePx * dpr);
    if (canvas.width !== targetBufferPx || canvas.height !== targetBufferPx) {
        canvas.width = targetBufferPx;
        canvas.height = targetBufferPx;
    }

    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const minSide = Math.min(w, h);
    const activeTheme = normalizeCompassThemeKey(blueCompassTheme);
    const isScreenTheme = activeTheme === 'screen';
    const isAquaTheme = activeTheme === 'aqua';
    const isElegantStyle = isScreenTheme || isAquaTheme;

    const outerR = minSide * 0.456;
    const innerR = outerR * 0.842;
    const maxOuterDrawR = minSide * 0.478;

    const sunNow = computeSolarPosition(lat, lon, activeDate);
    const nf = getNightFactor(sunNow ? sunNow.elevationDeg : -90);
    const outerBgColor = isElegantStyle ? mixHex('#232D2E', '#000000', nf) : mixHex('#1e3a8a', '#000000', nf);

    const stageEl = document.getElementById('map-stage');
    if (stageEl && stageEl.classList.contains('compass-mode')) stageEl.style.background = outerBgColor;
    if (layerEl) layerEl.style.background = outerBgColor;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = outerBgColor;
    ctx.fillRect(0, 0, w, h);

    const stripeEven = isScreenTheme ? mixHex('#180F44', '#08062E', nf) : (isAquaTheme ? mixHex('#065f46', '#022c22', nf) : mixHex('#4ea846', '#143319', nf));
    const stripeOdd = isScreenTheme ? mixHex('#2e3b6b', '#08062E', nf) : (isAquaTheme ? mixHex('#065f46', '#022c22', nf) : mixHex('#5bb852', '#1b4222', nf));
    const axisStroke = isScreenTheme ? mixRgba([226, 232, 240, 0.65], [148, 163, 184, 0.36], nf) : mixRgba([15, 45, 18, 0.55], [74, 222, 128, 0.24], nf);
    const tickStroke = isScreenTheme ? mixHex('#f8fafc', '#cbd5e1', nf) : (isAquaTheme ? mixHex('#d1fae5', '#6ee7b7', nf) : mixHex('#0f2912', '#86efac', nf));
    const degreeText = isScreenTheme ? mixHex('#ffffff', '#cbd5e1', nf) : (isAquaTheme ? mixHex('#ecfdf5', '#a7f3d0', nf) : '#ffffff');

    const azToRad = (deg) => ((deg - 90) * Math.PI) / 180;
    const projectElevToRadius = (elevationDeg) => Math.min(maxOuterDrawR, innerR * (1 - Math.max(-18, Math.min(90, elevationDeg)) / 90));

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = stripeEven;
    ctx.fillRect(cx - outerR, cy - outerR, outerR * 2, outerR * 2);
    if (!isElegantStyle) {
        const stripeW = (outerR * 2) / 10;
        for (let i = 0; i < 10; i++) {
            ctx.fillStyle = i % 2 === 0 ? stripeEven : stripeOdd;
            ctx.fillRect(cx - outerR + i * stripeW, cy - outerR, stripeW + 1, outerR * 2);
        }
    }

    const dayOfYear = getDayOfYearUTC(activeDate);
    const todayDecl = getSolarDeclinationAndEqTime(dayOfYear).decl;
    const latRad = Math.max(-89.99, Math.min(89.99, lat)) * DEG2RAD;
    const sinRefr = Math.sin(STANDARD_REFRACTION_ELEV_DEG * DEG2RAD);
    const cosHa = (sinRefr - Math.sin(latRad) * Math.sin(todayDecl)) / (Math.cos(latRad) * Math.cos(todayDecl));

    if (cosHa >= -1 && cosHa <= 1) {
        const haMax = Math.acos(cosHa);
        ctx.beginPath();
        for (let i = 0; i <= 100; i++) {
            const ha = -haMax + (2 * haMax * i) / 100;
            const p = computeSunFromHourAngle(latRad, todayDecl, ha);
            const r = projectElevToRadius(p.elevationDeg);
            const rad = azToRad(p.azimuthDeg);
            const px = cx + Math.cos(rad) * r;
            const py = cy + Math.sin(rad) * r;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = '#f97316';
        ctx.lineWidth = 2.8;
        ctx.stroke();
    }

    ctx.strokeStyle = axisStroke;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx, cy - innerR);
    ctx.lineTo(cx, cy + innerR);
    ctx.moveTo(cx - innerR, cy);
    ctx.lineTo(cx + innerR, cy);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.stroke();

    const degreeFontPx = Math.max(16, Math.round(outerR * 0.052));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let deg = 0; deg < 360; deg += 10) {
        const rad = azToRad(deg);
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(rad) * (outerR - 8), cy + Math.sin(rad) * (outerR - 8));
        ctx.lineTo(cx + Math.cos(rad) * outerR, cy + Math.sin(rad) * outerR);
        ctx.strokeStyle = tickStroke;
        ctx.lineWidth = deg % 30 === 0 ? 2 : 1.2;
        ctx.stroke();

        if (deg % 30 === 0) {
            const labelR = (outerR + innerR) / 2;
            ctx.save();
            ctx.translate(cx + Math.cos(rad) * labelR, cy + Math.sin(rad) * labelR);
            ctx.rotate(rad + Math.PI / 2);
            ctx.font = `700 ${degreeFontPx}px sans-serif`;
            ctx.fillStyle = degreeText;
            ctx.fillText(String(deg), 0, 0);
            ctx.restore();
        }
    }

    const cardinalFontPx = Math.max(24, Math.round(innerR * 0.12));
    ctx.font = `800 ${cardinalFontPx}px sans-serif`;
    ctx.fillStyle = '#f87171';
    [
        { txt: 'N', x: cx, y: cy - innerR * 0.72 },
        { txt: 'S', x: cx, y: cy + innerR * 0.72 },
        { txt: 'E', x: cx + innerR * 0.72, y: cy },
        { txt: 'W', x: cx - innerR * 0.72, y: cy }
    ].forEach((c) => ctx.fillText(c.txt, c.x, c.y));

    ctx.restore();

    const riseSetTimes = getSunriseSunsetTimesLocal(lat, lon, activeDate);
    updateStageCornerRiseSetBadges(true, riseSetTimes);

    const sunDayNow = isSunDayAtExactMinute(lat, lon, activeDate, sunNow);

    if (showMoonCompassAndBand) {
        const moonPos = computeLunarPositionAtDate(lat, lon, activeDate);
        const moonDayNow = isMoonDayAtExactMinute(lat, lon, activeDate, moonPos);
        const moonR = projectElevToRadius(moonPos.elevationDeg);
        const moonRad = azToRad(moonPos.azimuthDeg);
        const mx = cx + Math.cos(moonRad) * moonR;
        const my = cy + Math.sin(moonRad) * moonR;

        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(mx, my);
        ctx.strokeStyle = moonDayNow ? 'rgba(254, 243, 199, 0.95)' : 'rgba(148, 163, 184, 0.65)';
        ctx.lineWidth = 3;
        ctx.setLineDash([5, 3]);
        ctx.stroke();
        ctx.setLineDash([]);

        drawRealisticMoonOnCanvas(ctx, mx, my, COMPASS_BODY_RADIUS, getMoonIlluminationForDate(activeDate), moonDayNow);
    }

    if (sunNow) {
        const sunR = projectElevToRadius(sunNow.elevationDeg);
        const sunRad = azToRad(sunNow.azimuthDeg);
        const sx = cx + Math.cos(sunRad) * sunR;
        const sy = cy + Math.sin(sunRad) * sunR;

        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(sx, sy);
        ctx.strokeStyle = sunDayNow ? '#ef4444' : 'rgba(248, 113, 113, 0.65)';
        ctx.lineWidth = 4;
        ctx.stroke();

        drawRealisticSunOnCanvas(ctx, sx, sy, COMPASS_BODY_RADIUS, sunDayNow);
    }

    const polePalette = getPolePalette();
    ctx.beginPath();
    ctx.arc(cx, cy, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = polePalette.fill;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = polePalette.border;
    ctx.stroke();
}

function clearPoleAndShadowLayers() {
    if (typeof map === 'undefined' || !map) return;
    ['centerPoleMarker', 'shadowStickLine', 'shadowTipMarker'].forEach((k) => {
        if (window[k] && map.hasLayer(window[k])) {
            map.removeLayer(window[k]);
        }
        window[k] = null;
    });
}

function renderPoleAndShadowStick() {
    syncPoleControlsState();
    const readoutEl = document.getElementById('shadow-length-readout');
    if (!isSunLayerOn() || compassReplacesMap) {
        clearPoleAndShadowLayers();
        if (readoutEl && !isSunLayerOn()) readoutEl.textContent = 'Ombra: --';
        return;
    }
    const sun = computeSolarPosition(readLat(), readLon(), readActiveDate());
    const hasShadow = shouldCastPoleShadowAtExactMinute(readLat(), readLon(), readActiveDate(), sun);
    if (!hasShadow) {
        if (readoutEl) readoutEl.textContent = 'Ombra: Notte';
        return;
    }
    const shadowMeters = poleHeightMeters / Math.tan(getShadowElevationDeg(sun) * DEG2RAD);
    if (readoutEl) readoutEl.textContent = `Ombra: ${formatShadowMetersText(shadowMeters)}`;
}

function renderSunPositionOverlay() {
    if (typeof map === 'undefined' || !map || typeof sunGroup === 'undefined' || !sunGroup) return;
    sunGroup.clearLayers();
    if (!isSunLayerOn() || compassReplacesMap) {
        updateStageCornerRiseSetBadges(false, null);
        return;
    }
    const activeDate = readActiveDate();
    const riseSetTimes = getSunriseSunsetTimesLocal(readLat(), readLon(), activeDate);
    updateStageCornerRiseSetBadges(true, riseSetTimes);
}

function applySunAndCompassState() {
    syncPoleControlsState();
    const sunActive = isSunLayerOn();
    const useCompass = Boolean(sunActive && compassReplacesMap);
    const stageEl = document.getElementById('map-stage');
    const layer = document.getElementById('compass-view-layer');

    if (stageEl) stageEl.classList.toggle('compass-mode', useCompass);
    if (layer) layer.classList.toggle('active', useCompass);

    if (useCompass) {
        if (typeof map !== 'undefined' && map && typeof sunGroup !== 'undefined' && sunGroup && map.hasLayer(sunGroup)) {
            sunGroup.clearLayers();
            map.removeLayer(sunGroup);
        }
        clearPoleAndShadowLayers();
        drawCompassViewLayer();
    } else {
        if (stageEl) stageEl.style.background = '';
        if (typeof map !== 'undefined' && map) {
            try { map.invalidateSize({ pan: false }); } catch (e) {}
            if (sunActive && typeof sunGroup !== 'undefined' && sunGroup && !map.hasLayer(sunGroup)) {
                sunGroup.addTo(map);
            }
        }
        renderSunPositionOverlay();
        renderPoleAndShadowStick();
    }
}
