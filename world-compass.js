const COMPASS_BODY_RADIUS = 27;
const MAP_BODY_SIZE = 32;

function normalizeCompassThemeKey(rawTheme) {
    if (rawTheme === 'screen' || rawTheme === 'aqua') return rawTheme;
    if (rawTheme === 'dynamic') return 'screen';
    return 'classic';
}

const savedCompassTheme = safeGetStorage('sunclock_blue_compass_theme');
let blueCompassTheme = normalizeCompassThemeKey(savedCompassTheme);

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
    const raw = safeGetStorage('sunclock_theme_default_pole_colors');
    if (raw) {
        try {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
                ['classic', 'screen', 'aqua'].forEach((tKey) => {
                    const cVal = parsed[tKey];
                    if (cVal && POLE_COLOR_PALETTE[cVal]) {
                        base[tKey] = cVal;
                    }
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

const savedPoleColor = safeGetStorage('sunclock_pole_color');
let poleColorKey = (savedPoleColor && POLE_COLOR_PALETTE[savedPoleColor])
    ? savedPoleColor
    : getThemeDefaultPoleColor(blueCompassTheme);

function getPolePalette() {
    return POLE_COLOR_PALETTE[poleColorKey] || POLE_COLOR_PALETTE.red;
}

const realMoonImage = new Image();
realMoonImage.src = 'luna.jpg';
realMoonImage.onload = () => {
    try {
        if (typeof applySunAndCompassState === 'function') {
            applySunAndCompassState();
        }
    } catch (e) {}
};

function getMoonIlluminationForDate(date) {
    const sc = window.SunCalc;
    if (sc) {
        try {
            if (typeof sc.getMoonData === 'function') {
                const d = sc.getMoonData(date);
                if (d && d.illumination && typeof d.illumination.phase === 'number') {
                    return d.illumination;
                }
            }
            if (typeof sc.getMoonIllumination === 'function') {
                const ill = sc.getMoonIllumination(date);
                if (ill && typeof ill.phase === 'number') {
                    return ill;
                }
            }
        } catch (e) {}
    }
    const synodicMonth = 29.53058867;
    const daysSinceNew = ((date.getTime() - Date.UTC(2000, 0, 6, 18, 14, 0)) / 86400000) % synodicMonth;
    const phase = ((daysSinceNew / synodicMonth) + 1) % 1;
    return { phase, fraction: (1 - Math.cos(phase * Math.PI * 2)) / 2 };
}

function drawRealisticSunOnCanvas(ctx, cxCenter, cyCenter, r = COMPASS_BODY_RADIUS, isUp = true) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cxCenter, cyCenter, r, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();

    if (isUp) {
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(cxCenter - r - 2, cyCenter - r - 2, (r + 2) * 2, (r + 2) * 2);

        const sunGrad = ctx.createRadialGradient(
            cxCenter - r * 0.25, cyCenter - r * 0.25, Math.max(1, r * 0.12),
            cxCenter, cyCenter, r
        );
        sunGrad.addColorStop(0, '#ffffff');
        sunGrad.addColorStop(0.25, '#fef08a');
        sunGrad.addColorStop(0.6, '#f59e0b');
        sunGrad.addColorStop(1, '#c2410c');

        ctx.fillStyle = sunGrad;
        ctx.beginPath();
        ctx.arc(cxCenter, cyCenter, r, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
        ctx.beginPath();
        ctx.arc(cxCenter - r * 0.24, cyCenter - r * 0.24, r * 0.25, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        ctx.arc(cxCenter + r * 0.24, cyCenter + r * 0.24, r * 0.2, 0, Math.PI * 2);
        ctx.fill();
    } else {
        const nightGrad = ctx.createRadialGradient(
            cxCenter - r * 0.2, cyCenter - r * 0.2, Math.max(1, r * 0.15),
            cxCenter, cyCenter, r
        );
        nightGrad.addColorStop(0, '#991b1b');
        nightGrad.addColorStop(0.65, '#450a0a');
        nightGrad.addColorStop(1, '#1c1917');
        ctx.fillStyle = nightGrad;
        ctx.beginPath();
        ctx.arc(cxCenter, cyCenter, r, 0, Math.PI * 2);
        ctx.fill();
    }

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
    ctx.closePath();
    ctx.clip();

    if (realMoonImage.complete && realMoonImage.naturalWidth !== 0) {
        const zoomFactor = 1.55;
        const drawSize = r * 2 * zoomFactor;
        const offset = (drawSize - (r * 2)) / 2;
        ctx.drawImage(
            realMoonImage,
            (cxCenter - r) - offset,
            (cyCenter - r) - offset,
            drawSize,
            drawSize
        );
    } else {
        const bgGrad = ctx.createRadialGradient(
            cxCenter - r * 0.3, cyCenter - r * 0.3, r * 0.1,
            cxCenter, cyCenter, r
        );
        bgGrad.addColorStop(0, '#f1f5f9');
        bgGrad.addColorStop(0.4, '#cbd5e1');
        bgGrad.addColorStop(0.8, '#64748b');
        bgGrad.addColorStop(1, '#334155');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(cxCenter - r - 2, cyCenter - r - 2, (r + 2) * 2, (r + 2) * 2);
    }

    if (illumination && typeof illumination.phase !== 'undefined') {
        const phase = illumination.phase;
        const d = r * Math.cos(phase * tau);

        ctx.fillStyle = isUp ? 'rgba(0, 0, 0, 0.88)' : 'rgba(15, 23, 42, 0.90)';
        ctx.beginPath();

        const isWaxing = phase <= 0.5;
        ctx.arc(cxCenter, cyCenter, r, -Math.PI / 2, Math.PI / 2, isWaxing);

        const outerRx = Math.abs(d);
        const sweepFlag = (d >= 0) === isWaxing;
        ctx.ellipse(cxCenter, cyCenter, outerRx, r, 0, Math.PI / 2, -Math.PI / 2, sweepFlag);

        ctx.closePath();
        ctx.fill();
    }

    if (!isUp) {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.42)';
        ctx.fillRect(cxCenter - r - 2, cyCenter - r - 2, (r + 2) * 2, (r + 2) * 2);
    }

    ctx.restore();

    ctx.strokeStyle = isUp ? 'rgba(255, 255, 255, 0.85)' : 'rgba(148, 163, 184, 0.72)';
    ctx.lineWidth = Math.max(1.5, r * 0.11);
    ctx.beginPath();
    ctx.arc(cxCenter, cyCenter, r, 0, tau);
    ctx.stroke();
}

function createSunMapIcon(isUp = true, size = MAP_BODY_SIZE) {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    drawRealisticSunOnCanvas(ctx, size / 2, size / 2, size / 2 - 2.5, isUp);
    return L.divIcon({
        className: 'celestial-map-icon',
        html: `<img src="${c.toDataURL('image/png')}" alt="Sole" />`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2]
    });
}

function createMoonMapIcon(date, isUp = true, size = MAP_BODY_SIZE) {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const illum = getMoonIlluminationForDate(date);
    drawRealisticMoonOnCanvas(ctx, size / 2, size / 2, size / 2 - 2.5, illum, isUp);
    return L.divIcon({
        className: 'celestial-map-icon',
        html: `<img src="${c.toDataURL('image/png')}" alt="Luna" />`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2]
    });
}

function roundToSecondMs(dateObj) {
    if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) return null;
    return Math.round(dateObj.getTime() / 1000) * 1000;
}

function toSecondOfDayLocal(dateObj, lat, lon) {
    if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) return null;
    const roundedMs = roundToSecondMs(dateObj);
    const stdOffset = getPreciseStandardTimezone(lat, lon);
    const dstActive = getCurrentDstStateForCoords(lat, lon, new Date(roundedMs));
    const effOffset = stdOffset + (dstActive ? 1 : 0);
    const shifted = new Date(roundedMs + effOffset * 3600000);
    return shifted.getUTCHours() * 3600 + shifted.getUTCMinutes() * 60 + shifted.getUTCSeconds();
}

function getLocalMidnightRefDate(lat, lon, activeDate) {
    const stdOffset = getPreciseStandardTimezone(lat, lon);
    const dstApprox = getCurrentDstStateForCoords(lat, lon, activeDate);
    const effOffset = stdOffset + (dstApprox ? 1 : 0);
    const tzName = safeResolveTzName(lat, lon);
    const cal = getLocalCalendarPartsForTz(activeDate, tzName, effOffset);
    const midnightLocalAsUtc = Date.UTC(cal.year, cal.month - 1, cal.day, 0, 0, 0);
    return new Date(midnightLocalAsUtc - effOffset * 3600000);
}

function getExactDaylightTimestamps(lat, lon, activeDate) {
    if (window.SunCalc && typeof window.SunCalc.getTimes === 'function') {
        const midnightRef = getLocalMidnightRefDate(lat, lon, activeDate);
        const times = window.SunCalc.getTimes(midnightRef, lat, lon);
        if (times && times.sunrise && times.sunset &&
            !Number.isNaN(times.sunrise.getTime()) && !Number.isNaN(times.sunset.getTime())) {
            return {
                riseSecMs: roundToSecondMs(times.sunrise),
                setSecMs: roundToSecondMs(times.sunset)
            };
        }
    }
    return null;
}

function getDaylightSecondBounds(lat, lon, activeDate) {
    const exactTs = getExactDaylightTimestamps(lat, lon, activeDate);
    if (exactTs && exactTs.riseSecMs !== null && exactTs.setSecMs !== null) {
        return {
            riseSec: toSecondOfDayLocal(new Date(exactTs.riseSecMs), lat, lon),
            setSec: toSecondOfDayLocal(new Date(exactTs.setSecMs), lat, lon)
        };
    }
    const stdOffset = getPreciseStandardTimezone(lat, lon);
    const dstActive = getCurrentDstStateForCoords(lat, lon, activeDate);
    const offsetHours = stdOffset + (dstActive ? 1 : 0);
    const shifted = new Date(activeDate.getTime() + offsetHours * 3600000);
    const dayStartUtc = Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate(), 0, 0, 0);
    const dayOfYear = getDayOfYearUTC(new Date(dayStartUtc));
    const { decl, eqTime } = getSolarDeclinationAndEqTime(dayOfYear);
    const latRad = Math.max(-89.99, Math.min(89.99, lat)) * DEG2RAD;
    const sinRefr = Math.sin(STANDARD_REFRACTION_ELEV_DEG * DEG2RAD);
    const cosHa = (sinRefr - Math.sin(latRad) * Math.sin(decl)) / (Math.cos(latRad) * Math.cos(decl));
    if (cosHa > 1 || cosHa < -1) return null;

    const haDeg = Math.acos(cosHa) * RAD2DEG;
    const solarNoonUtcHours = 12 - (eqTime + 4 * lon) / 60;
    const halfDayHours = haDeg / 15;
    const sunriseUtcMs = dayStartUtc + (solarNoonUtcHours - halfDayHours) * 3600000;
    const sunsetUtcMs = dayStartUtc + (solarNoonUtcHours + halfDayHours) * 3600000;

    return {
        riseSec: toSecondOfDayLocal(new Date(sunriseUtcMs), lat, lon),
        setSec: toSecondOfDayLocal(new Date(sunsetUtcMs), lat, lon)
    };
}

function isSunDayAtExactSecond(lat, lon, activeDate, fallbackSun) {
    const nowSecMs = roundToSecondMs(activeDate);
    const exactTs = getExactDaylightTimestamps(lat, lon, activeDate);
    if (nowSecMs !== null && exactTs && exactTs.riseSecMs !== null && exactTs.setSecMs !== null) {
        return nowSecMs >= exactTs.riseSecMs && nowSecMs <= exactTs.setSecMs;
    }

    const nowSec = toSecondOfDayLocal(activeDate, lat, lon);
    const bounds = getDaylightSecondBounds(lat, lon, activeDate);
    if (nowSec === null || !bounds || bounds.riseSec === null || bounds.setSec === null) {
        return Boolean(fallbackSun && fallbackSun.isUp);
    }
    if (bounds.riseSec <= bounds.setSec) {
        return nowSec >= bounds.riseSec && nowSec <= bounds.setSec;
    }
    return nowSec >= bounds.riseSec || nowSec <= bounds.setSec;
}

function shouldCastPoleShadowAtExactSecond(lat, lon, activeDate, sunPos) {
    if (!sunPos) return false;
    return isSunDayAtExactSecond(lat, lon, activeDate, sunPos);
}

function getShadowElevationDeg(sunPos) {
    if (!sunPos || typeof sunPos.elevationDeg !== 'number' || Number.isNaN(sunPos.elevationDeg)) {
        return 0.5;
    }
    return Math.max(0.5, sunPos.elevationDeg + Math.abs(STANDARD_REFRACTION_ELEV_DEG));
}

function isMoonDayAtExactSecond(lat, lon, activeDate, fallbackMoon) {
    const nowSec = toSecondOfDayLocal(activeDate, lat, lon);
    if (nowSec === null || !window.SunCalc || typeof window.SunCalc.getMoonTimes !== 'function') {
        return Boolean(fallbackMoon && fallbackMoon.isUp);
    }
    const mTimes = window.SunCalc.getMoonTimes(activeDate, lat, lon, false);
    if (!mTimes) {
        return Boolean(fallbackMoon && fallbackMoon.isUp);
    }
    if (mTimes.alwaysUp) return true;
    if (mTimes.alwaysDown) return false;

    const riseSec = mTimes.rise ? toSecondOfDayLocal(mTimes.rise, lat, lon) : null;
    const setSec = mTimes.set ? toSecondOfDayLocal(mTimes.set, lat, lon) : null;

    if (riseSec !== null && setSec !== null) {
        if (riseSec <= setSec) {
            return nowSec >= riseSec && nowSec <= setSec;
        }
        return nowSec >= riseSec || nowSec <= setSec;
    }
    if (riseSec !== null) {
        return nowSec >= riseSec ? true : Boolean(fallbackMoon && fallbackMoon.isUp);
    }
    if (setSec !== null) {
        return nowSec <= setSec ? true : Boolean(fallbackMoon && fallbackMoon.isUp);
    }
    return Boolean(fallbackMoon && fallbackMoon.isUp);
}

function clamp01(v) {
    return Math.max(0, Math.min(1, v));
}

function lerp(a, b, t) {
    return a + (b - a) * t;
}

function mixHex(hexDay, hexNight, nightFactor) {
    const t = clamp01(nightFactor);
    const d = parseInt(hexDay.replace('#', ''), 16);
    const n = parseInt(hexNight.replace('#', ''), 16);
    const r = Math.round(lerp((d >> 16) & 255, (n >> 16) & 255, t));
    const g = Math.round(lerp((d >> 8) & 255, (n >> 8) & 255, t));
    const b = Math.round(lerp(d & 255, n & 255, t));
    return `rgb(${r}, ${g}, ${b})`;
}

function mixRgba(rgbDay, rgbaNight, nightFactor) {
    const t = clamp01(nightFactor);
    const r = Math.round(lerp(rgbDay[0], rgbaNight[0], t));
    const g = Math.round(lerp(rgbDay[1], rgbaNight[1], t));
    const b = Math.round(lerp(rgbDay[2], rgbaNight[2], t));
    const a = lerp(rgbDay[3], rgbaNight[3], t);
    return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
}

function getNightFactor(sunElevationDeg) {
    if (typeof sunElevationDeg !== 'number' || Number.isNaN(sunElevationDeg)) return 1;
    return clamp01((6 - sunElevationDeg) / 12);
}

function isCompassActiveNow() {
    const sunActive = (typeof showSun !== 'undefined') ? Boolean(showSun) : false;
    return Boolean(sunActive && compassReplacesMap);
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
    safeSetStorage('sunclock_blue_compass_theme', blueCompassTheme);
    poleColorKey = getThemeDefaultPoleColor(blueCompassTheme);
    safeSetStorage('sunclock_pole_color', poleColorKey);
    syncCompassThemeSelect();
    if (typeof syncPoleControlsState === 'function') {
        syncPoleControlsState();
    }
    applySunAndCompassState();
}

function syncCompassReplacesMapCheckbox() {
    const cb = document.getElementById('toggle-compass-replaces-map');
    if (cb) cb.checked = Boolean(compassReplacesMap);
}

function formatDateWithOffsetHHMMSS(date, offsetHours) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '--:--:--';
    const roundedMs = Math.round(date.getTime() / 1000) * 1000;
    const shifted = new Date(roundedMs + (offsetHours * 3600000));
    const hh = String(shifted.getUTCHours()).padStart(2, '0');
    const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
    const ss = String(shifted.getUTCSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
}

function formatDateInTimeZoneHHMMSS(date, tzName, fallbackOffsetHours) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '--:--:--';
    const roundedDate = new Date(Math.round(date.getTime() / 1000) * 1000);
    if (tzName && tzName !== 'UTC') {
        try {
            const fmt = new Intl.DateTimeFormat('en-GB', {
                timeZone: tzName,
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
                hour12: false
            });
            const parts = fmt.formatToParts(roundedDate);
            const hh = parts.find(p => p.type === 'hour')?.value;
            const mm = parts.find(p => p.type === 'minute')?.value;
            const ss = parts.find(p => p.type === 'second')?.value;
            if (hh && mm && ss) {
                return `${hh.padStart(2, '0')}:${mm.padStart(2, '0')}:${ss.padStart(2, '0')}`;
            }
        } catch (e) {}
    }
    return formatDateWithOffsetHHMMSS(roundedDate, fallbackOffsetHours);
}

function getLocalCalendarPartsForTz(date, tzName, fallbackOffsetHours) {
    if (tzName && tzName !== 'UTC') {
        try {
            const fmt = new Intl.DateTimeFormat('en-CA', {
                timeZone: tzName,
                year: 'numeric',
                month: '2-digit',
                day: '2-digit'
            });
            const parts = fmt.formatToParts(date);
            const y = parseInt(parts.find(p => p.type === 'year')?.value || '', 10);
            const m = parseInt(parts.find(p => p.type === 'month')?.value || '', 10);
            const d = parseInt(parts.find(p => p.type === 'day')?.value || '', 10);
            if (!Number.isNaN(y) && !Number.isNaN(m) && !Number.isNaN(d)) {
                return { year: y, month: m, day: d };
            }
        } catch (e) {}
    }
    const shifted = new Date(date.getTime() + (fallbackOffsetHours * 3600000));
    return {
        year: shifted.getUTCFullYear(),
        month: shifted.getUTCMonth() + 1,
        day: shifted.getUTCDate()
    };
}

function getSunriseSunsetTimesLocal(lat, lon, activeDate) {
    const refDate = (activeDate instanceof Date && !Number.isNaN(activeDate.getTime()))
        ? activeDate
        : new Date();

    const stdOffset = (typeof getPreciseStandardTimezone === 'function')
        ? getPreciseStandardTimezone(lat, lon)
        : Math.round(lon / 15);

    const dstActive = (typeof getCurrentDstStateForCoords === 'function')
        ? Boolean(getCurrentDstStateForCoords(lat, lon, refDate))
        : false;

    const offsetHours = stdOffset + (dstActive ? 1 : 0);
    const tzName = (typeof safeResolveTzName === 'function')
        ? safeResolveTzName(lat, lon)
        : ((typeof currentTz !== 'undefined' && currentTz) ? currentTz : 'UTC');

    const midnightRef = getLocalMidnightRefDate(lat, lon, refDate);

    if (window.SunCalc && typeof window.SunCalc.getTimes === 'function') {
        const times = window.SunCalc.getTimes(midnightRef, lat, lon);
        if (times && times.sunrise && times.sunset &&
            !Number.isNaN(times.sunrise.getTime()) && !Number.isNaN(times.sunset.getTime())) {
            return {
                sunriseStr: formatDateInTimeZoneHHMMSS(times.sunrise, tzName, offsetHours),
                sunsetStr: formatDateInTimeZoneHHMMSS(times.sunset, tzName, offsetHours),
                dstActive
            };
        }
    }

    return null;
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

function computeAutomaticHourLabelPositions(hourItems, cx, cy, innerR, cardinalsCanvas, hourFontPx) {
    const labelRadius = Math.max(15, hourFontPx * 0.56);
    const maxAllowedR = Math.max(24, innerR - labelRadius - 4);
    const minCenterDist = Math.max(20, hourFontPx * 0.72);
    const placed = [];

    const clampInsideInnerDial = (x, y) => {
        let px = x;
        let py = y;
        const dx = px - cx;
        const dy = py - cy;
        const dist = Math.hypot(dx, dy);

        if (dist > maxAllowedR && dist > 1e-6) {
            const s = maxAllowedR / dist;
            px = cx + dx * s;
            py = cy + dy * s;
        } else if (dist < minCenterDist) {
            const ux = dist > 1e-6 ? dx / dist : 0;
            const uy = dist > 1e-6 ? dy / dist : -1;
            px = cx + ux * minCenterDist;
            py = cy + uy * minCenterDist;
        }
        return { x: px, y: py };
    };

    const scorePosition = (x, y, anchorPx, anchorPy) => {
        let penalty = 0;

        for (let c = 0; c < cardinalsCanvas.length; c++) {
            const card = cardinalsCanvas[c];
            const d = Math.hypot(x - card.x, y - card.y);
            const minClear = labelRadius + Math.max(16, hourFontPx * 0.52);
            if (d < minClear) {
                penalty += (minClear - d) * 6;
            }
        }

        for (let p = 0; p < placed.length; p++) {
            const prev = placed[p];
            const d = Math.hypot(x - prev.x, y - prev.y);
            const minClear = labelRadius * 2.25;
            if (d < minClear) {
                penalty += (minClear - d) * 7;
            }
        }

        for (let h = 0; h < hourItems.length; h++) {
            const otherDot = hourItems[h];
            const d = Math.hypot(x - otherDot.px, y - otherDot.py);
            const minDotClear = labelRadius + 9;
            if (d < minDotClear) {
                penalty += (minDotClear - d) * 4;
            }
        }

        const distFromAnchor = Math.hypot(x - anchorPx, y - anchorPy);
        penalty += distFromAnchor * 0.14;
        return penalty;
    };

    hourItems.forEach((item) => {
        const vx = item.px - cx;
        const vy = item.py - cy;
        const vLen = Math.hypot(vx, vy) || 1;
        const outX = vx / vLen;
        const outY = vy / vLen;
        const inX = -outX;
        const inY = -outY;

        const radialRatio = Math.hypot(vx, vy) / Math.max(1, innerR);
        const primaryX = radialRatio > 0.56 ? inX : outX;
        const primaryY = radialRatio > 0.56 ? inY : outY;

        const candidateDirs = [
            { x: primaryX, y: primaryY },
            { x: inX, y: inY },
            { x: outX, y: outY },
            { x: -outY, y: outX },
            { x: outY, y: -outX },
            { x: (inX - outY) * 0.7071, y: (inY + outX) * 0.7071 },
            { x: (inX + outY) * 0.7071, y: (inY - outX) * 0.7071 },
            { x: (outX - outY) * 0.7071, y: (outY + outX) * 0.7071 },
            { x: (outX + outY) * 0.7071, y: (outY - outX) * 0.7071 }
        ];

        const stepOffsets = [
            Math.max(16, hourFontPx * 0.58),
            Math.max(24, hourFontPx * 0.84),
            Math.max(32, hourFontPx * 1.12)
        ];

        let bestPt = clampInsideInnerDial(
            item.px + primaryX * stepOffsets[0],
            item.py + primaryY * stepOffsets[0]
        );
        let bestScore = scorePosition(bestPt.x, bestPt.y, item.px, item.py);

        for (let sIdx = 0; sIdx < stepOffsets.length; sIdx++) {
            const distStep = stepOffsets[sIdx];
            for (let dIdx = 0; dIdx < candidateDirs.length; dIdx++) {
                const dir = candidateDirs[dIdx];
                const cand = clampInsideInnerDial(
                    item.px + dir.x * distStep,
                    item.py + dir.y * distStep
                );
                const sc = scorePosition(cand.x, cand.y, item.px, item.py);
                if (sc < bestScore) {
                    bestScore = sc;
                    bestPt = cand;
                }
            }
        }

        for (let iter = 0; iter < 8; iter++) {
            let fx = 0;
            let fy = 0;

            for (let c = 0; c < cardinalsCanvas.length; c++) {
                const card = cardinalsCanvas[c];
                const dx = bestPt.x - card.x;
                const dy = bestPt.y - card.y;
                const d = Math.hypot(dx, dy);
                const minClear = labelRadius + Math.max(16, hourFontPx * 0.52);
                if (d < minClear) {
                    const nx = d > 1e-5 ? dx / d : (bestPt.x - cx) / (Math.hypot(bestPt.x - cx, bestPt.y - cy) || 1);
                    const ny = d > 1e-5 ? dy / d : (bestPt.y - cy) / (Math.hypot(bestPt.x - cx, bestPt.y - cy) || 1);
                    fx += nx * (minClear - d) * 0.55;
                    fy += ny * (minClear - d) * 0.55;
                }
            }

            for (let p = 0; p < placed.length; p++) {
                const prev = placed[p];
                const dx = bestPt.x - prev.x;
                const dy = bestPt.y - prev.y;
                const d = Math.hypot(dx, dy);
                const minClear = labelRadius * 2.2;
                if (d < minClear) {
                    const nx = d > 1e-5 ? dx / d : 1;
                    const ny = d > 1e-5 ? dy / d : 0;
                    fx += nx * (minClear - d) * 0.55;
                    fy += ny * (minClear - d) * 0.55;
                }
            }

            if (Math.hypot(fx, fy) < 0.25) break;
            bestPt = clampInsideInnerDial(bestPt.x + fx, bestPt.y + fy);
        }

        placed.push({
            labelTxt: item.labelTxt,
            px: item.px,
            py: item.py,
            x: bestPt.x,
            y: bestPt.y
        });
    });

    return placed;
}

/**
 * Calcola la lunghezza in pixel dell'ombra del pilastro sulle bussole (tutti e 3 i temi),
 * allungandola in estate quando l'elevazione solare è alta.
 */
function computeCompassSummerBoostedShadowPx(poleMeters, sunPos, innerR) {
    const elevDeg = getShadowElevationDeg(sunPos);
    const elevRad = elevDeg * DEG2RAD;
    const realShadowMeters = poleMeters / Math.tan(elevRad);

    // Riduzione dello smorzamento alle alte elevazioni tipiche dell'estate
    const highSunFactor = Math.max(0.55, Math.min(1.0, elevDeg / 65));
    const effectiveShadowMeters = realShadowMeters / highSunFactor;
    const ratioToPole = Math.min(8.5, effectiveShadowMeters / Math.max(1, poleMeters));

    const baseShadowLen = innerR * 0.36;
    const rawLen = baseShadowLen * (0.75 + ratioToPole * 0.52);
    return Math.min(innerR * 0.92, Math.max(innerR * 0.24, rawLen));
}

function drawCompassViewLayer() {
    const canvas = document.getElementById('compass-view-canvas');
    const layerEl = document.getElementById('compass-view-layer');
    if (!canvas || typeof currentLat === 'undefined' || typeof currentLon === 'undefined') return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const layerW = layerEl ? layerEl.clientWidth : window.innerWidth;
    const layerH = layerEl ? layerEl.clientHeight : window.innerHeight;
    const squarePx = Math.max(240, Math.round(Math.min(layerW || 420, layerH || 420)));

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

    const activeDate = getActiveDate();
    const sunNow = computeSolarPosition(currentLat, currentLon, activeDate);
    const nf = getNightFactor(sunNow ? sunNow.elevationDeg : -90);
    const aquaDayBoost = isAquaTheme ? (1 - nf) : 0;

    const outerBgColor = isElegantStyle
        ? mixHex('#232D2E', '#000000', nf)
        : mixHex('#1e3a8a', '#000000', nf);
    const stageEl = document.getElementById('map-stage');
    if (stageEl && stageEl.classList.contains('compass-mode')) {
        stageEl.style.background = outerBgColor;
    }
    if (layerEl) {
        layerEl.style.background = outerBgColor;
    }

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = outerBgColor;
    ctx.fillRect(0, 0, w, h);

    const stripeEven = isScreenTheme
        ? mixHex('#180F44', '#08062E', nf)
        : (isAquaTheme
            ? mixHex('#065f46', '#022c22', nf)
            : mixHex('#4ea846', '#143319', nf));
    const stripeOdd = isScreenTheme
        ? mixHex('#2e3b6b', '#08062E', nf)
        : (isAquaTheme
            ? mixHex('#065f46', '#022c22', nf)
            : mixHex('#5bb852', '#1b4222', nf));
    const ringOverlay = isScreenTheme
        ? mixRgba([56, 72, 118, 0.36], [8, 6, 46, 0.52], nf)
        : (isAquaTheme
            ? mixRgba([6, 95, 70, 0.35], [2, 44, 34, 0.52], nf)
            : mixRgba([34, 94, 34, 0.35], [8, 22, 11, 0.58], nf));
    const axisStroke = isScreenTheme
        ? mixRgba([226, 232, 240, 0.65], [148, 163, 184, 0.36], nf)
        : (isAquaTheme
            ? mixRgba([167, 243, 208, 0.55], [110, 231, 183, 0.35], nf)
            : mixRgba([15, 45, 18, 0.55], [74, 222, 128, 0.24], nf));
    const tickStroke = isScreenTheme
        ? mixHex('#f8fafc', '#cbd5e1', nf)
        : (isAquaTheme
            ? mixHex('#d1fae5', '#6ee7b7', nf)
            : mixHex('#0f2912', '#86efac', nf));
    const dayOuterFillColor = isScreenTheme
        ? mixRgba([122, 112, 178, 0.78 * 0.69], [51, 47, 74, 0.85 * 0.69], nf)
        : (isAquaTheme
            ? mixRgba([56, 189, 248, 0.35], [14, 116, 144, 0.35], nf)
            : mixRgba([56, 189, 248, 0.35], [13, 148, 136, 0.35], nf));
    const degreeText = isScreenTheme
        ? mixHex('#ffffff', '#cbd5e1', nf)
        : (isAquaTheme ? mixHex('#ecfdf5', '#a7f3d0', nf) : '#ffffff');
    const cardinalText = '#f87171';

    const azToRad = (deg) => ((deg - 90) * Math.PI) / 180;
    const projectElevToRadius = (elevationDeg) => {
        const clampedElev = Math.max(-18, Math.min(90, elevationDeg));
        return Math.min(maxOuterDrawR, innerR * (1 - clampedElev / 90));
    };

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.clip();

    if (isElegantStyle) {
        ctx.fillStyle = stripeEven;
        ctx.fillRect(cx - outerR, cy - outerR, outerR * 2, outerR * 2);
    } else {
        const stripeCount = 10;
        const stripeW = (outerR * 2) / stripeCount;
        for (let i = 0; i < stripeCount; i++) {
            ctx.fillStyle = i % 2 === 0 ? stripeEven : stripeOdd;
            ctx.fillRect(cx - outerR + i * stripeW, cy - outerR, stripeW + 1, outerR * 2);
        }
        ctx.beginPath();
        ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
        ctx.arc(cx, cy, innerR, 0, Math.PI * 2, true);
        ctx.fillStyle = ringOverlay;
        ctx.fill();
    }

    const year = activeDate.getUTCFullYear();
    const juneDate = new Date(Date.UTC(year, 5, 21, 12, 0, 0));
    const decDate = new Date(Date.UTC(year, 11, 21, 12, 0, 0));
    const juneDecl = getSolarDeclinationAndEqTime(getDayOfYearUTC(juneDate)).decl;
    const decDecl = getSolarDeclinationAndEqTime(getDayOfYearUTC(decDate)).decl;

    const buildDayArcCanvas = (declRad, steps = 120) => {
        const latRad = Math.max(-89.99, Math.min(89.99, currentLat)) * DEG2RAD;
        const sinRefr = Math.sin(STANDARD_REFRACTION_ELEV_DEG * DEG2RAD);
        const cosHa = (sinRefr - Math.sin(latRad) * Math.sin(declRad)) / (Math.cos(latRad) * Math.cos(declRad));
        if (cosHa > 1) return { pts: [], azPts: [], riseAz: null, setAz: null, full: false };
        if (cosHa < -1) {
            const pts = [];
            const azPts = [];
            for (let i = 0; i <= steps; i++) {
                const ha = -Math.PI + (2 * Math.PI * i) / steps;
                const p = computeSunFromHourAngle(latRad, declRad, ha);
                const r = projectElevToRadius(p.elevationDeg);
                const rad = azToRad(p.azimuthDeg);
                azPts.push(p.azimuthDeg);
                pts.push({ x: cx + Math.cos(rad) * r, y: cy + Math.sin(rad) * r });
            }
            return { pts, azPts, riseAz: null, setAz: null, full: true };
        }
        const haMax = Math.acos(cosHa);
        const pts = [];
        const azPts = [];
        let riseAz = 90;
        let setAz = 270;
        for (let i = 0; i <= steps; i++) {
            const ha = -haMax + (2 * haMax * i) / steps;
            const p = computeSunFromHourAngle(latRad, declRad, ha);
            if (i === 0) riseAz = p.azimuthDeg;
            if (i === steps) setAz = p.azimuthDeg;
            const r = projectElevToRadius(p.elevationDeg);
            const rad = azToRad(p.azimuthDeg);
            azPts.push(p.azimuthDeg);
            pts.push({ x: cx + Math.cos(rad) * r, y: cy + Math.sin(rad) * r });
        }
        return { pts, azPts, riseAz, setAz, full: false };
    };

    const juneArc = buildDayArcCanvas(juneDecl, 120);
    const decArc = buildDayArcCanvas(decDecl, 120);

    if (!juneArc.full && !decArc.full && juneArc.pts.length > 1 && decArc.pts.length > 1 && juneArc.riseAz !== null && decArc.riseAz !== null) {
        const horizonPts = (azFrom, azTo, steps = 24) => {
            const diff = ((azTo - azFrom + 540) % 360) - 180;
            const out = [];
            for (let i = 0; i <= steps; i++) {
                const az = (azFrom + (diff * i) / steps + 360) % 360;
                const rad = azToRad(az);
                out.push({ x: cx + Math.cos(rad) * innerR, y: cy + Math.sin(rad) * innerR });
            }
            return out;
        };
        const westJoin = horizonPts(juneArc.setAz, decArc.setAz, 24);
        const eastJoin = horizonPts(decArc.riseAz, juneArc.riseAz, 24);
        const poly = [...juneArc.pts, ...westJoin, ...[...decArc.pts].reverse(), ...eastJoin];

        ctx.beginPath();
        poly.forEach((pt, idx) => {
            if (idx === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
        });
        ctx.closePath();
        ctx.fillStyle = isScreenTheme
            ? mixRgba([112, 90, 70, 0.85], [52, 41, 32, 0.85], nf)
            : mixRgba([250, 204, 21, 0.24], [202, 138, 4, 0.14], nf);
        ctx.fill();
    }

    const dayOfYear = getDayOfYearUTC(activeDate);
    const todayDecl = getSolarDeclinationAndEqTime(dayOfYear).decl;
    const todayArc = buildDayArcCanvas(todayDecl, 120);

    if (todayArc.full && todayArc.azPts.length > 1) {
        ctx.beginPath();
        ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
        ctx.fillStyle = dayOuterFillColor;
        ctx.fill();
    } else if (todayArc.azPts.length > 1) {
        const outerSectorPts = todayArc.azPts.map((az) => {
            const rad = azToRad(az);
            return { x: cx + Math.cos(rad) * outerR, y: cy + Math.sin(rad) * outerR };
        });
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        outerSectorPts.forEach((pt) => {
            ctx.lineTo(pt.x, pt.y);
        });
        ctx.closePath();
        ctx.fillStyle = dayOuterFillColor;
        ctx.fill();
    }

    ctx.strokeStyle = axisStroke;
    ctx.lineWidth = isAquaTheme ? (1.2 + aquaDayBoost * 0.4) : (isScreenTheme ? 1.4 : 1.6);
    ctx.beginPath();
    ctx.moveTo(cx, cy - innerR);
    ctx.lineTo(cx, cy + innerR);
    ctx.moveTo(cx - innerR, cy);
    ctx.lineTo(cx + innerR, cy);
    ctx.stroke();

    if (!isElegantStyle) {
        [30, 60].forEach((elevGuide) => {
            const guideR = innerR * (1 - elevGuide / 90);
            ctx.save();
            ctx.beginPath();
            ctx.arc(cx, cy, guideR, 0, Math.PI * 2);
            ctx.strokeStyle = 'rgba(15, 45, 18, 0.22)';
            ctx.lineWidth = 1.1;
            ctx.setLineDash([4, 4]);
            ctx.stroke();
            ctx.restore();
        });
    }

    const degreeFontPx = isElegantStyle
        ? Math.max(18, Math.round(outerR * 0.050))
        : Math.max(22, Math.round(outerR * 0.068));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const stepDeg = isElegantStyle ? 2 : 5;
    for (let deg = 0; deg < 360; deg += stepDeg) {
        const rad = azToRad(deg);
        if (isElegantStyle) {
            const isMajor10 = deg % 10 === 0;
            const isMajor5 = deg % 5 === 0;
            const tickLen = isMajor10 ? 10 : (isMajor5 ? 7 : 4);
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(rad) * (outerR - tickLen), cy + Math.sin(rad) * (outerR - tickLen));
            ctx.lineTo(cx + Math.cos(rad) * outerR, cy + Math.sin(rad) * outerR);
            ctx.strokeStyle = tickStroke;
            ctx.lineWidth = isMajor10 ? 1.8 : 1.1;
            ctx.stroke();

            if (isMajor10) {
                const labelR = (outerR + innerR) / 2 + 1;
                ctx.save();
                ctx.translate(cx + Math.cos(rad) * labelR, cy + Math.sin(rad) * labelR);
                ctx.rotate(rad + Math.PI / 2);
                ctx.font = `400 ${degreeFontPx}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
                ctx.fillStyle = degreeText;
                ctx.fillText(String(deg), 0, 0);
                ctx.restore();
            }
        } else {
            const isMajor30 = deg % 30 === 0;
            const isMajor15 = deg % 15 === 0;
            const isMajor10 = deg % 10 === 0;
            const tickLen = isMajor30 ? 15 : (isMajor15 ? 11 : (isMajor10 ? 7 : 4));

            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(rad) * (outerR - tickLen), cy + Math.sin(rad) * (outerR - tickLen));
            ctx.lineTo(cx + Math.cos(rad) * outerR, cy + Math.sin(rad) * outerR);
            ctx.strokeStyle = tickStroke;
            ctx.lineWidth = isMajor30 ? 2.4 : (isMajor15 ? 1.8 : 1.1);
            ctx.stroke();

            if (isMajor30) {
                const labelR = (outerR + innerR) / 2;
                ctx.save();
                ctx.translate(cx + Math.cos(rad) * labelR, cy + Math.sin(rad) * labelR);
                ctx.rotate(rad + Math.PI / 2);
                ctx.font = `800 ${degreeFontPx}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
                ctx.strokeStyle = '#0f172a';
                ctx.lineWidth = 5;
                ctx.strokeText(String(deg), 0, 0);
                ctx.fillStyle = degreeText;
                ctx.fillText(String(deg), 0, 0);
                ctx.restore();
            }
        }
    }

    ctx.beginPath();
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
    ctx.strokeStyle = axisStroke;
    ctx.lineWidth = isElegantStyle ? 1.6 : 1.8;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.strokeStyle = isScreenTheme
        ? mixRgba([255, 255, 255, 0.85], [203, 213, 225, 0.55], nf)
        : (isAquaTheme
            ? mixRgba([167, 243, 208, 0.72], [110, 231, 183, 0.42], nf)
            : axisStroke);
    ctx.lineWidth = isElegantStyle ? 1.8 : 2.0;
    ctx.stroke();

    const drawArcPts = (pts, color, width) => {
        if (!pts || pts.length < 2) return;
        ctx.beginPath();
        pts.forEach((pt, idx) => {
            if (idx === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
        });
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.stroke();
    };
    drawArcPts(
        juneArc.pts,
        isScreenTheme
            ? mixHex('#fde047', '#eab308', nf)
            : (isAquaTheme ? mixHex('#facc15', '#a16207', nf) : mixHex('#eab308', '#a16207', nf)),
        isAquaTheme ? (1.8 + aquaDayBoost * 0.6) : (isScreenTheme ? 2.0 : 2.2)
    );
    drawArcPts(
        decArc.pts,
        isScreenTheme
            ? mixHex('#fbbf24', '#d99b26', nf)
            : (isAquaTheme ? mixHex('#fbbf24', '#9a3412', nf) : mixHex('#f59e0b', '#9a3412', nf)),
        isAquaTheme ? (1.8 + aquaDayBoost * 0.6) : (isScreenTheme ? 2.0 : 2.2)
    );
    drawArcPts(
        todayArc.pts,
        isScreenTheme
            ? mixHex('#38bdf8', '#94a3b8', nf)
            : (isAquaTheme ? mixHex('#38bdf8', '#0284c7', nf) : mixHex('#f97316', '#ea580c', nf)),
        isAquaTheme ? (2.2 + aquaDayBoost * 0.7) : (isScreenTheme ? 2.4 : 3.2)
    );

    const riseSet = getSunriseSunsetAzimuths(currentLat, todayDecl);
    const riseSetTimes = getSunriseSunsetTimesLocal(currentLat, currentLon, activeDate);
    updateStageCornerRiseSetBadges(true, riseSetTimes);

    if (riseSet) {
        const riseRad = azToRad(riseSet.sunriseAz);
        const setRad = azToRad(riseSet.sunsetAz);
        ctx.strokeStyle = isScreenTheme
            ? mixRgba([251, 146, 60, 0.92], [148, 163, 184, 0.72], nf)
            : (isAquaTheme
                ? mixRgba([56, 189, 248, 0.90], [2, 132, 199, 0.62], nf)
                : mixHex('#fb923c', '#f59e0b', nf));
        ctx.lineWidth = isAquaTheme ? (1.8 + aquaDayBoost * 0.4) : (isScreenTheme ? 2.0 : 2.5);

        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(riseRad) * innerR, cy + Math.sin(riseRad) * innerR);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(setRad) * innerR, cy + Math.sin(setRad) * innerR);
        ctx.stroke();
    }

    const cardinalFontPx = isElegantStyle
        ? Math.max(28, Math.round(innerR * 0.12))
        : Math.max(34, Math.round(innerR * 0.145));
    const cardinalsCanvas = [
        { txt: 'N', x: cx, y: cy - innerR * 0.74 },
        { txt: 'S', x: cx, y: cy + innerR * 0.74 },
        { txt: 'E', x: cx + innerR * 0.74, y: cy },
        { txt: 'W', x: cx - innerR * 0.74, y: cy }
    ];

    const localOffsetHours = getLocalOffsetHoursForMap(currentLat, currentLon, activeDate);
    const sampleHours = [0, 3, 6, 9, 12, 15, 18, 21];
    const hourFontPx = Math.max(28, Math.round(innerR * 0.105));
    const activeHourItems = [];

    sampleHours.forEach((localHour) => {
        const utcH = ((localHour - localOffsetHours) % 24 + 24) % 24;
        const hPos = computeSolarPositionForUtcHours(currentLat, currentLon, utcH, dayOfYear);
        if (!hPos.isUp) return;
        const r = projectElevToRadius(hPos.elevationDeg);
        const rad = azToRad(hPos.azimuthDeg);
        const px = cx + Math.cos(rad) * r;
        const py = cy + Math.sin(rad) * r;

        ctx.beginPath();
        ctx.arc(px, py, isAquaTheme ? (7.5 + aquaDayBoost * 1.5) : (isScreenTheme ? 8.0 : 9.5), 0, Math.PI * 2);
        ctx.fillStyle = isScreenTheme
            ? mixHex('#fef08a', '#cbd5e1', nf)
            : (isAquaTheme ? mixHex('#fde047', '#eab308', nf) : '#fde047');
        ctx.fill();

        activeHourItems.push({
            labelTxt: String(localHour),
            px,
            py
        });
    });

    const autoHourLabels = computeAutomaticHourLabelPositions(
        activeHourItems,
        cx,
        cy,
        innerR,
        cardinalsCanvas,
        hourFontPx
    );

    autoHourLabels.forEach((lbl) => {
        ctx.save();
        ctx.font = isElegantStyle
            ? `400 ${hourFontPx}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`
            : `900 ${hourFontPx}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (isElegantStyle) {
            ctx.fillStyle = isScreenTheme
                ? mixHex('#ffffff', '#e2e8f0', nf)
                : (isAquaTheme ? mixHex('#fef08a', '#facc15', nf) : '#e2e8f0');
            ctx.fillText(lbl.labelTxt, lbl.x, lbl.y);
        } else {
            ctx.fillStyle = '#fef08a';
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = 6.5;
            ctx.strokeText(lbl.labelTxt, lbl.x, lbl.y);
            ctx.fillText(lbl.labelTxt, lbl.x, lbl.y);
        }
        ctx.restore();
    });

    ctx.font = isElegantStyle
        ? `400 ${cardinalFontPx}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`
        : `900 ${cardinalFontPx}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    cardinalsCanvas.forEach((c) => {
        if (!isElegantStyle) {
            ctx.strokeStyle = '#0f172a';
            ctx.lineWidth = 6.5;
            ctx.strokeText(c.txt, c.x, c.y);
        }
        ctx.fillStyle = cardinalText;
        ctx.fillText(c.txt, c.x, c.y);
    });

    ctx.restore();

    if (riseSet) {
        const riseRad = azToRad(riseSet.sunriseAz);
        const setRad = azToRad(riseSet.sunsetAz);
        ctx.strokeStyle = isScreenTheme
            ? mixRgba([251, 146, 60, 0.92], [148, 163, 184, 0.72], nf)
            : (isAquaTheme
                ? mixRgba([56, 189, 248, 0.90], [2, 132, 199, 0.62], nf)
                : 'rgba(251, 146, 60, 0.85)');
        ctx.lineWidth = 1.8;
        ctx.setLineDash([4, 3]);

        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(riseRad) * innerR, cy + Math.sin(riseRad) * innerR);
        ctx.lineTo(cx + Math.cos(riseRad) * outerR, cy + Math.sin(riseRad) * outerR);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(setRad) * innerR, cy + Math.sin(setRad) * innerR);
        ctx.lineTo(cx + Math.cos(setRad) * outerR, cy + Math.sin(setRad) * outerR);
        ctx.stroke();
        ctx.setLineDash([]);
    }

    if (shouldCastPoleShadowAtExactSecond(currentLat, currentLon, activeDate, sunNow)) {
        const shadowAzDeg = (sunNow.azimuthDeg + 180) % 360;
        const shadowRad = azToRad(shadowAzDeg);
        const shadowLenPx = computeCompassSummerBoostedShadowPx(poleHeightMeters, sunNow, innerR);

        const tipX = cx + Math.cos(shadowRad) * shadowLenPx;
        const tipY = cy + Math.sin(shadowRad) * shadowLenPx;

        const shadowStrokeCol = isScreenTheme
            ? mixHex('#090d16', '#000000', nf)
            : (isAquaTheme ? mixHex('#022c22', '#000000', nf) : '#000000');
        const shadowBorderCol = isScreenTheme
            ? 'rgba(254, 240, 138, 0.35)'
            : (isAquaTheme ? 'rgba(167, 243, 208, 0.35)' : '#000000');
        const shadowTipCol = '#000000';

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(tipX, tipY);
        ctx.strokeStyle = shadowBorderCol;
        ctx.lineWidth = 8.0;
        ctx.lineCap = 'round';
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(tipX, tipY);
        ctx.strokeStyle = shadowStrokeCol;
        ctx.lineWidth = 5.8;
        ctx.lineCap = 'round';
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(tipX, tipY, 4.2, 0, Math.PI * 2);
        ctx.fillStyle = shadowTipCol;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = shadowBorderCol;
        ctx.stroke();
        ctx.restore();
    }

    const sunDayNow = isSunDayAtExactSecond(currentLat, currentLon, activeDate, sunNow);

    if (showMoonCompassAndBand) {
        const moonPos = computeLunarPositionAtDate(currentLat, currentLon, activeDate);
        const moonDayNow = isMoonDayAtExactSecond(currentLat, currentLon, activeDate, moonPos);
        const moonR = projectElevToRadius(moonPos.elevationDeg);
        const moonRad = azToRad(moonPos.azimuthDeg);
        const mx = cx + Math.cos(moonRad) * moonR;
        const my = cy + Math.sin(moonRad) * moonR;

        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(mx, my);
        ctx.strokeStyle = moonDayNow ? 'rgba(254, 243, 199, 0.95)' : 'rgba(148, 163, 184, 0.65)';
        ctx.lineWidth = 3.2;
        ctx.setLineDash([5, 3]);
        ctx.stroke();
        ctx.setLineDash([]);

        const moonIllum = getMoonIlluminationForDate(activeDate);
        drawRealisticMoonOnCanvas(ctx, mx, my, COMPASS_BODY_RADIUS, moonIllum, moonDayNow);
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
        ctx.lineWidth = 4.2;
        ctx.stroke();

        drawRealisticSunOnCanvas(ctx, sx, sy, COMPASS_BODY_RADIUS, sunDayNow);
    }

    const polePalette = getPolePalette();
    const poleBorderCol = isElegantStyle ? '#000000' : '#0f172a';
    const polePinBorderCol = isElegantStyle ? '#000000' : polePalette.border;
    const obeliskHeightPx = Math.max(12, Math.min(34, 10 + (poleHeightMeters / 60) * 22));
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx - 4.2, cy);
    ctx.lineTo(cx, cy - obeliskHeightPx);
    ctx.lineTo(cx + 4.2, cy);
    ctx.closePath();
    ctx.fillStyle = polePalette.shaft;
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = poleBorderCol;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, 5.2, 0, Math.PI * 2);
    ctx.fillStyle = polePalette.fill;
    ctx.fill();
    ctx.lineWidth = 2.0;
    ctx.strokeStyle = polePinBorderCol;
    ctx.stroke();
    ctx.restore();
}

function applySunAndCompassState() {
    const isSunActive = (typeof showSun !== 'undefined') ? Boolean(showSun) : false;
    const useFullBlueCompass = Boolean(isSunActive && compassReplacesMap);
    const stageEl = document.getElementById('map-stage');
    const layer = document.getElementById('compass-view-layer');

    syncCompassThemeSelect();

    if (stageEl) {
        stageEl.classList.toggle('compass-mode', useFullBlueCompass);
    }
    if (layer) {
        layer.classList.toggle('active', useFullBlueCompass);
    }

    if (useFullBlueCompass) {
        if (typeof sunGroup !== 'undefined' && map.hasLayer(sunGroup)) {
            sunGroup.clearLayers();
            map.removeLayer(sunGroup);
        }
        if (typeof clearPoleAndShadowLayers === 'function') {
            clearPoleAndShadowLayers();
        }
        if (typeof renderPoleAndShadowStick === 'function') {
            renderPoleAndShadowStick();
        }
        drawCompassViewLayer();
    } else {
        if (stageEl) stageEl.style.background = '';
        try { map.invalidateSize({ pan: false }); } catch (e) {}

        if (isSunActive) {
            if (typeof sunGroup !== 'undefined' && !map.hasLayer(sunGroup)) {
                sunGroup.addTo(map);
            }
            if (typeof renderSunPositionOverlay === 'function') {
                renderSunPositionOverlay();
            }
        } else {
            updateStageCornerRiseSetBadges(false, null);
            if (typeof sunGroup !== 'undefined') {
                sunGroup.clearLayers();
                if (map.hasLayer(sunGroup)) {
                    map.removeLayer(sunGroup);
                }
            }
        }

        if (typeof renderPoleAndShadowStick === 'function') {
            renderPoleAndShadowStick();
        }
    }
}

function syncCompassLayerVisibility() {
    applySunAndCompassState();
}

function onCompassReplacesMapToggle(checked) {
    compassReplacesMap = Boolean(checked);
    safeSetStorage('sunclock_compass_replaces_map', String(compassReplacesMap));
    syncCompassReplacesMapCheckbox();
    applySunAndCompassState();
}

function syncMoonCompassCheckbox() {
    const cb = document.getElementById('toggle-moon-compass');
    if (cb) cb.checked = Boolean(showMoonCompassAndBand);
}

function onMoonCompassToggle(checked) {
    showMoonCompassAndBand = Boolean(checked);
    safeSetStorage('sunclock_moon_compass', String(showMoonCompassAndBand));
    syncMoonCompassCheckbox();
    applySunAndCompassState();
}
