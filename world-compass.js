const savedMoonCompass = safeGetStorage('sunclock_moon_compass');
let showMoonCompassAndBand = savedMoonCompass === null ? true : (savedMoonCompass === 'true');
let compassReplacesMap = safeGetStorage('sunclock_compass_replaces_map') === 'true';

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

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const STANDARD_REFRACTION_ELEV_DEG = -0.833;

function floorToMinuteMs(dateObj) {
    if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) return null;
    return Math.floor(dateObj.getTime() / 60000) * 60000;
}

function toMinuteOfDayLocal(dateObj, lat, lon) {
    if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) return null;
    const stdOffset = getPreciseStandardTimezone(lat, lon);
    const dstActive = getCurrentDstStateForCoords(lat, lon, dateObj);
    const effOffset = stdOffset + (dstActive ? 1 : 0);
    const shifted = new Date(dateObj.getTime() + effOffset * 3600000);
    return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
}

function getExactDaylightTimestamps(lat, lon, activeDate) {
    if (window.SunCalc && typeof window.SunCalc.getTimes === 'function') {
        const stdOffset = getPreciseStandardTimezone(lat, lon);
        const dstApprox = getCurrentDstStateForCoords(lat, lon, activeDate);
        const effOffset = stdOffset + (dstApprox ? 1 : 0);
        const shifted = new Date(activeDate.getTime() + effOffset * 3600000);
        const noonLocalAsUtc = new Date(Date.UTC(
            shifted.getUTCFullYear(),
            shifted.getUTCMonth(),
            shifted.getUTCDate(),
            12, 0, 0
        ));
        const noonRef = new Date(noonLocalAsUtc.getTime() - effOffset * 3600000);
        const times = window.SunCalc.getTimes(noonRef, lat, lon);
        if (times && times.sunrise && times.sunset &&
            !Number.isNaN(times.sunrise.getTime()) && !Number.isNaN(times.sunset.getTime())) {
            return {
                riseMinMs: floorToMinuteMs(times.sunrise),
                setMinMs: floorToMinuteMs(times.sunset)
            };
        }
    }
    return null;
}

function getDaylightMinuteBounds(lat, lon, activeDate) {
    const exactTs = getExactDaylightTimestamps(lat, lon, activeDate);
    if (exactTs && exactTs.riseMinMs !== null && exactTs.setMinMs !== null) {
        return {
            riseMin: toMinuteOfDayLocal(new Date(exactTs.riseMinMs), lat, lon),
            setMin: toMinuteOfDayLocal(new Date(exactTs.setMinMs), lat, lon)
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
        riseMin: toMinuteOfDayLocal(new Date(sunriseUtcMs), lat, lon),
        setMin: toMinuteOfDayLocal(new Date(sunsetUtcMs), lat, lon)
    };
}

function isSunDayAtExactMinute(lat, lon, activeDate, fallbackSun) {
    const nowMinMs = floorToMinuteMs(activeDate);
    const exactTs = getExactDaylightTimestamps(lat, lon, activeDate);
    if (nowMinMs !== null && exactTs && exactTs.riseMinMs !== null && exactTs.setMinMs !== null) {
        return nowMinMs >= exactTs.riseMinMs && nowMinMs <= exactTs.setMinMs;
    }

    const nowMin = toMinuteOfDayLocal(activeDate, lat, lon);
    const bounds = getDaylightMinuteBounds(lat, lon, activeDate);
    if (nowMin === null || !bounds || bounds.riseMin === null || bounds.setMin === null) {
        return Boolean(fallbackSun && fallbackSun.isUp);
    }
    if (bounds.riseMin <= bounds.setMin) {
        return nowMin >= bounds.riseMin && nowMin <= bounds.setMin;
    }
    return nowMin >= bounds.riseMin || nowMin <= bounds.setMin;
}

function shouldCastPoleShadowAtExactMinute(lat, lon, activeDate, sunPos) {
    if (!sunPos) return false;
    return isSunDayAtExactMinute(lat, lon, activeDate, sunPos);
}

function getShadowElevationDeg(sunPos) {
    if (!sunPos || typeof sunPos.elevationDeg !== 'number' || Number.isNaN(sunPos.elevationDeg)) {
        return 0.5;
    }
    return Math.max(0.5, sunPos.elevationDeg + Math.abs(STANDARD_REFRACTION_ELEV_DEG));
}

function isMoonDayAtExactMinute(lat, lon, activeDate, fallbackMoon) {
    const nowMin = toMinuteOfDayLocal(activeDate, lat, lon);
    if (nowMin === null || !window.SunCalc || typeof window.SunCalc.getMoonTimes !== 'function') {
        return Boolean(fallbackMoon && fallbackMoon.isUp);
    }
    const mTimes = window.SunCalc.getMoonTimes(activeDate, lat, lon, false);
    if (!mTimes) {
        return Boolean(fallbackMoon && fallbackMoon.isUp);
    }
    if (mTimes.alwaysUp) return true;
    if (mTimes.alwaysDown) return false;

    const riseMin = mTimes.rise ? toMinuteOfDayLocal(mTimes.rise, lat, lon) : null;
    const setMin = mTimes.set ? toMinuteOfDayLocal(mTimes.set, lat, lon) : null;

    if (riseMin !== null && setMin !== null) {
        if (riseMin <= setMin) {
            return nowMin >= riseMin && nowMin <= setMin;
        }
        return nowMin >= riseMin || nowMin <= setMin;
    }
    if (riseMin !== null) {
        return nowMin >= riseMin ? true : Boolean(fallbackMoon && fallbackMoon.isUp);
    }
    if (setMin !== null) {
        return nowMin <= setMin ? true : Boolean(fallbackMoon && fallbackMoon.isUp);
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

function formatEventHHMMForCoords(eventDate, lat, lon, fallbackOffsetHours) {
    if (!(eventDate instanceof Date) || Number.isNaN(eventDate.getTime())) return '--:--';
    const eventOffset = getLocalOffsetHoursForMap(lat, lon, eventDate);
    const effOffset = (typeof eventOffset === 'number' && !Number.isNaN(eventOffset))
        ? eventOffset
        : fallbackOffsetHours;
    const shifted = new Date(eventDate.getTime() + effOffset * 3600000);
    return `${String(shifted.getUTCHours()).padStart(2, '0')}:${String(shifted.getUTCMinutes()).padStart(2, '0')}`;
}

function getSunriseSunsetTimesLocal(lat, lon, activeDate) {
    const stdOffset = getPreciseStandardTimezone(lat, lon);
    const dstActive = getCurrentDstStateForCoords(lat, lon, activeDate);
    const offsetHours = stdOffset + (dstActive ? 1 : 0);

    if (window.SunCalc && typeof window.SunCalc.getTimes === 'function') {
        const shifted = new Date(activeDate.getTime() + offsetHours * 3600000);
        const noonLocalAsUtc = new Date(Date.UTC(
            shifted.getUTCFullYear(),
            shifted.getUTCMonth(),
            shifted.getUTCDate(),
            12, 0, 0
        ));
        const noonRef = new Date(noonLocalAsUtc.getTime() - offsetHours * 3600000);
        const times = window.SunCalc.getTimes(noonRef, lat, lon);
        if (times && times.sunrise && times.sunset &&
            !Number.isNaN(times.sunrise.getTime()) && !Number.isNaN(times.sunset.getTime())) {
            return {
                sunriseStr: formatEventHHMMForCoords(times.sunrise, lat, lon, offsetHours),
                sunsetStr: formatEventHHMMForCoords(times.sunset, lat, lon, offsetHours),
                dstActive
            };
        }
    }

    const shifted = new Date(activeDate.getTime() + offsetHours * 3600000);
    const y = shifted.getUTCFullYear();
    const m = shifted.getUTCMonth();
    const d = shifted.getUTCDate();
    const dayStartUtc = Date.UTC(y, m, d, 0, 0, 0);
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
        sunriseStr: formatEventHHMMForCoords(new Date(sunriseUtcMs), lat, lon, offsetHours),
        sunsetStr: formatEventHHMMForCoords(new Date(sunsetUtcMs), lat, lon, offsetHours),
        dstActive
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
    safeSetStorage('sunclock_moon_compass', String(showMoonCompassAndBand));
    syncMoonCompassCheckbox();
    applySunAndCompassState();
}

const savedPoleHeight = parseFloat(safeGetStorage('sunclock_pole_height_m'));
let poleHeightMeters = (!Number.isNaN(savedPoleHeight) && savedPoleHeight >= 1 && savedPoleHeight <= 100)
    ? savedPoleHeight
    : 20.0;

function formatShadowMetersText(meters) {
    if (meters === null || typeof meters === 'undefined' || Number.isNaN(meters)) return '--';
    if (meters <= 0) return 'Notte';
    return meters >= 1000 ? `${(meters / 1000).toFixed(2)} km` : `${meters.toFixed(1)} m`;
}

function syncPoleControlsState() {
    syncCompassThemeSelect();
    syncCompassReplacesMapCheckbox();
    syncMoonCompassCheckbox();
    const sunActive = (typeof showSun !== 'undefined') ? Boolean(showSun) : false;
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
    if (box) {
        box.classList.toggle('disabled', !sunActive);
    }

    if (winEl && typeof currentLat !== 'undefined' && typeof currentLon !== 'undefined') {
        const rs = getSunriseSunsetTimesLocal(currentLat, currentLon, getActiveDate());
        winEl.textContent = rs
            ? `🌅 Alba: ${rs.sunriseStr} • 🌇 Tramonto: ${rs.sunsetStr} (ombra al minuto)`
            : '🌅 Alba/Tramonto: --:-- • --:--';
    }

    if (hintEl) {
        hintEl.innerHTML = sunActive
            ? 'Regola l\'altezza del pilastro centrale: l\'ombra è attiva dal minuto dell\'alba al minuto del tramonto.'
            : 'Attiva il tasto <strong>Sole</strong> per selezionare l\'altezza del pilastro e l\'ombra.';
    }
}

function onPoleHeightChange(val) {
    if (typeof showSun === 'undefined' || !showSun) {
        syncPoleControlsState();
        return;
    }
    const num = parseFloat(val);
    if (Number.isNaN(num) || num <= 0) return;
    poleHeightMeters = num;
    safeSetStorage('sunclock_pole_height_m', String(poleHeightMeters));
    syncPoleControlsState();
    renderPoleAndShadowStick();
}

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
    syncPoleControlsState();
    applySunAndCompassState();
}

function syncCompassReplacesMapCheckbox() {
    const cb = document.getElementById('toggle-compass-replaces-map');
    if (cb) cb.checked = Boolean(compassReplacesMap);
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

    if (shouldCastPoleShadowAtExactMinute(currentLat, currentLon, activeDate, sunNow)) {
        const shadowAzDeg = (sunNow.azimuthDeg + 180) % 360;
        const shadowRad = azToRad(shadowAzDeg);
        const summerBoostElevRad = Math.max(0.08, getShadowElevationDeg(sunNow) * DEG2RAD * 0.62);
        const realShadowMeters = poleHeightMeters / Math.tan(summerBoostElevRad);
        const ratioToPole = Math.min(7.5, realShadowMeters / Math.max(1, poleHeightMeters));
        const baseShadowLen = innerR * 0.34;
        const shadowLenPx = Math.min(innerR * 0.92, Math.max(22, baseShadowLen * ratioToPole));

        const readoutEl = document.getElementById('shadow-length-readout');
        if (readoutEl) {
            readoutEl.textContent = `Ombra: ${formatShadowMetersText(realShadowMeters)}`;
        }

        const tipX = cx + Math.cos(shadowRad) * shadowLenPx;
        const tipY = cy + Math.sin(shadowRad) * shadowLenPx;

        const shadowStrokeCol = '#000000';
        const shadowBorderCol = '#000000';
        const shadowTipCol = '#000000';

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(tipX, tipY);
        ctx.strokeStyle = shadowBorderCol;
        ctx.lineWidth = 7.5;
        ctx.lineCap = 'round';
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(tipX, tipY);
        ctx.strokeStyle = shadowStrokeCol;
        ctx.lineWidth = 5.5;
        ctx.lineCap = 'round';
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(tipX, tipY, 3.8, 0, Math.PI * 2);
        ctx.fillStyle = shadowTipCol;
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = shadowBorderCol;
        ctx.stroke();
        ctx.restore();
    } else {
        const readoutEl = document.getElementById('shadow-length-readout');
        if (readoutEl) {
            readoutEl.textContent = 'Ombra: Notte';
        }
    }

    const sunDayNow = isSunDayAtExactMinute(currentLat, currentLon, activeDate, sunNow);

    if (showMoonCompassAndBand) {
        const moonPos = computeLunarPositionAtDate(currentLat, currentLon, activeDate);
        const moonDayNow = isMoonDayAtExactMinute(currentLat, currentLon, activeDate, moonPos);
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
        if (map && sunGroup && map.hasLayer(sunGroup)) {
            sunGroup.clearLayers();
            map.removeLayer(sunGroup);
        }
        clearPoleAndShadowLayers();
        drawCompassViewLayer();
    } else {
        if (stageEl) stageEl.style.background = '';
        if (map) {
            try { map.invalidateSize({ pan: false }); } catch (e) {}
        }

        if (isSunActive) {
            if (map && sunGroup && !map.hasLayer(sunGroup)) {
                sunGroup.addTo(map);
            }
            renderSunPositionOverlay();
        } else {
            updateStageCornerRiseSetBadges(false, null);
            if (sunGroup) {
                sunGroup.clearLayers();
                if (map && map.hasLayer(sunGroup)) {
                    map.removeLayer(sunGroup);
                }
            }
        }

        renderPoleAndShadowStick();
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

function computeSolsticeShadowMeters(lat, lon, activeDate, isSummer) {
    const utcHours = activeDate.getUTCHours() + activeDate.getUTCMinutes() / 60 + activeDate.getUTCSeconds() / 3600;
    const solsticeDayOfYear = isSummer ? 172 : 355;
    const pos = computeSolarPositionForUtcHours(lat, lon, utcHours, solsticeDayOfYear);
    const effElev = getShadowElevationDeg(pos);
    if (!pos || effElev <= 0.5) return 0;
    return poleHeightMeters / Math.tan(effElev * DEG2RAD);
}

function getSublunarPoint(date) {
    const daysSinceJ2000 = (date.getTime() - Date.UTC(2000, 0, 1, 12, 0, 0)) / 86400000;
    const L = ((218.316 + 13.176396 * daysSinceJ2000) % 360 + 360) % 360;
    const M = ((134.963 + 13.064993 * daysSinceJ2000) % 360 + 360) % 360;
    const F = ((93.272 + 13.229350 * daysSinceJ2000) % 360 + 360) % 360;

    const lonEclRad = (
        L +
        6.289 * Math.sin(M * DEG2RAD) -
        1.274 * Math.sin((2 * L - M) * DEG2RAD) +
        0.658 * Math.sin(2 * L * DEG2RAD)
    ) * DEG2RAD;
    const latEclRad = 5.128 * Math.sin(F * DEG2RAD) * DEG2RAD;
    const obliquityRad = 23.439 * DEG2RAD;

    const sinDec = Math.sin(latEclRad) * Math.cos(obliquityRad) +
        Math.cos(latEclRad) * Math.sin(obliquityRad) * Math.sin(lonEclRad);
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
                const azimuthDeg = ((180 + moon.azimuth * RAD2DEG) % 360 + 360) % 360;
                const elevationDeg = moon.altitude * RAD2DEG;
                return { azimuthDeg, elevationDeg, isUp: elevationDeg > 0 };
            }
        } catch (e) {}
    }

    const sub = getSublunarPoint(date);
    const localSiderealDeg = ((sub.gmstDeg + lon) % 360 + 360) % 360;
    const haDeg = ((localSiderealDeg - sub.raDeg + 540) % 360) - 180;
    const latRad = Math.max(-89.99, Math.min(89.99, lat)) * DEG2RAD;
    return computeBodyFromHourAngle(latRad, sub.decRad, haDeg * DEG2RAD);
}

function projectMoonContinuousToScreenCompass(ptCenter, radiusPx, azimuthDeg, elevationDeg) {
    const clampedElev = Math.max(-35, Math.min(90, elevationDeg));
    const radialFraction = Math.max(0.05, Math.min(1.08, 1 - (clampedElev / 90)));
    return pointFromScreenPolar(ptCenter, radiusPx, radialFraction, azimuthDeg);
}

function appendMoonMarkerToSunLayer(activeDate) {
    if (!map || !sunGroup) return;
    const subMoon = getSublunarPoint(activeDate);
    const moonLocal = computeLunarPositionAtDate(currentLat, currentLon, activeDate);
    const moonDayNow = isMoonDayAtExactMinute(currentLat, currentLon, activeDate, moonLocal);

    L.marker([subMoon.lat, subMoon.lon], {
        icon: createMoonMapIcon(activeDate, moonDayNow, MAP_BODY_SIZE),
        interactive: false,
        zIndexOffset: 750
    })
        .bindTooltip(
            `🌕 Luna: ${subMoon.lat.toFixed(1)}°, ${subMoon.lon.toFixed(1)}°${moonDayNow ? '' : ' (Notte lunare qui)'}`,
            { direction: 'top' }
        )
        .addTo(sunGroup);
}

function appendMoonCompassAndBandToSunLayer(center, ptCenter, radiusPx, activeDate) {
    if (!showMoonCompassAndBand || !map || !sunGroup) return;

    const moonPos = computeLunarPositionAtDate(currentLat, currentLon, activeDate);
    const moonDayNow = isMoonDayAtExactMinute(currentLat, currentLon, activeDate, moonPos);
    const moonPt = projectMoonContinuousToScreenCompass(ptCenter, radiusPx, moonPos.azimuthDeg, moonPos.elevationDeg);

    L.polyline([center, moonPt], {
        color: moonDayNow ? '#fde68a' : '#475569',
        weight: 2.2,
        opacity: moonDayNow ? 0.92 : 0.72,
        dashArray: moonDayNow ? null : '3 4',
        interactive: false
    }).addTo(sunGroup);

    L.marker(moonPt, {
        icon: createMoonMapIcon(activeDate, moonDayNow, MAP_BODY_SIZE),
        interactive: false,
        zIndexOffset: 800
    })
        .bindTooltip(
            `🌕 Luna • Azimut: ${moonPos.azimuthDeg.toFixed(1)}° • Altitudine: ${moonPos.elevationDeg.toFixed(1)}°${moonDayNow ? '' : ' (Notte lunare)'}`,
            { direction: 'top' }
        )
        .addTo(sunGroup);
}

let centerPoleMarker = null;
let shadowStickLine = null;
let shadowTipMarker = null;

function clearPoleAndShadowLayers() {
    if (!map) return;
    if (centerPoleMarker && map.hasLayer(centerPoleMarker)) {
        map.removeLayer(centerPoleMarker);
    }
    centerPoleMarker = null;

    if (shadowStickLine && map.hasLayer(shadowStickLine)) {
        map.removeLayer(shadowStickLine);
    }
    shadowStickLine = null;

    if (shadowTipMarker && map.hasLayer(shadowTipMarker)) {
        map.removeLayer(shadowTipMarker);
    }
    shadowTipMarker = null;
}

function offsetLatLonByMeters(lat, lon, northMeters, eastMeters) {
    const dLat = northMeters / 111320;
    const dLon = eastMeters / (111320 * Math.cos(lat * DEG2RAD));
    return [lat + dLat, lon + dLon];
}

function renderPoleAndShadowStick() {
    syncPoleControlsState();
    const readoutEl = document.getElementById('shadow-length-readout');
    const summerEl = document.getElementById('summer-shadow-ref');
    const winterEl = document.getElementById('winter-shadow-ref');

    if (!showSun || !map || !map._loaded) {
        clearPoleAndShadowLayers();
        if (readoutEl) readoutEl.textContent = 'Ombra: --';
        if (summerEl) summerEl.textContent = '--';
        if (winterEl) winterEl.textContent = '--';
        return;
    }

    if (typeof currentLat !== 'number' || typeof currentLon !== 'number' || Number.isNaN(currentLat) || Number.isNaN(currentLon)) {
        return;
    }

    const activeDate = getActiveDate();
    const sun = computeSolarPosition(currentLat, currentLon, activeDate);
    const hasShadowAtMinute = shouldCastPoleShadowAtExactMinute(currentLat, currentLon, activeDate, sun);
    const summerM = computeSolsticeShadowMeters(currentLat, currentLon, activeDate, true);
    const winterM = computeSolsticeShadowMeters(currentLat, currentLon, activeDate, false);
    if (summerEl) summerEl.textContent = formatShadowMetersText(summerM);
    if (winterEl) winterEl.textContent = formatShadowMetersText(winterM);

    if (!hasShadowAtMinute) {
        if (readoutEl) readoutEl.textContent = 'Ombra: Notte';
    } else {
        const elevRad = getShadowElevationDeg(sun) * DEG2RAD;
        const realShadowMeters = poleHeightMeters / Math.tan(elevRad);
        if (readoutEl) {
            readoutEl.textContent = `Ombra: ${formatShadowMetersText(realShadowMeters)}`;
        }
    }

    if (compassReplacesMap) {
        clearPoleAndShadowLayers();
        return;
    }

    const polePalette = getPolePalette();
    const poleIcon = L.divIcon({
        className: 'center-pole-icon',
        html: `<div class="center-pole-pin"><div class="center-pole-core" style="background:${polePalette.fill};border-color:${polePalette.border};"></div></div>`,
        iconSize: [14, 14],
        iconAnchor: [0, 0]
    });

    if (!centerPoleMarker) {
        centerPoleMarker = L.marker([currentLat, currentLon], {
            icon: poleIcon,
            interactive: false,
            zIndexOffset: 950
        }).addTo(map);
    } else {
        centerPoleMarker.setLatLng([currentLat, currentLon]);
        centerPoleMarker.setIcon(poleIcon);
    }

    if (!hasShadowAtMinute) {
        if (shadowStickLine && map.hasLayer(shadowStickLine)) {
            map.removeLayer(shadowStickLine);
        }
        shadowStickLine = null;
        if (shadowTipMarker && map.hasLayer(shadowTipMarker)) {
            map.removeLayer(shadowTipMarker);
        }
        shadowTipMarker = null;
        return;
    }

    const elevRad = getShadowElevationDeg(sun) * DEG2RAD;
    const realShadowMeters = poleHeightMeters / Math.tan(elevRad);
    const shadowBearingRad = ((sun.azimuthDeg + 180) % 360) * DEG2RAD;
    const currentZoom = map.getZoom();
    let tipLatLng;

    if (currentZoom >= 12) {
        const clampedMeters = Math.min(realShadowMeters, 4000);
        const northM = clampedMeters * Math.cos(shadowBearingRad);
        const eastM = clampedMeters * Math.sin(shadowBearingRad);
        tipLatLng = offsetLatLonByMeters(currentLat, currentLon, northM, eastM);
    } else {
        const ptCenter = map.latLngToContainerPoint(L.latLng(currentLat, currentLon));
        const proportionalPx = Math.max(12, Math.min(110, 12 + realShadowMeters * 0.55));
        const dx = proportionalPx * Math.sin(shadowBearingRad);
        const dy = -proportionalPx * Math.cos(shadowBearingRad);
        const tipPxPt = L.point(ptCenter.x + dx, ptCenter.y + dy);
        const ll = map.containerPointToLatLng(tipPxPt);
        tipLatLng = [ll.lat, ll.lng];
    }

    const stickCoords = [[currentLat, currentLon], tipLatLng];
    const stickStyle = {
        color: '#000000',
        weight: 4,
        opacity: 0.96,
        lineCap: 'round',
        interactive: false
    };

    if (!shadowStickLine) {
        shadowStickLine = L.polyline(stickCoords, stickStyle).addTo(map);
    } else {
        shadowStickLine.setLatLngs(stickCoords);
        shadowStickLine.setStyle(stickStyle);
    }

    if (!shadowTipMarker) {
        shadowTipMarker = L.circleMarker(tipLatLng, {
            radius: 3.5,
            color: '#000000',
            weight: 1.5,
            fillColor: '#000000',
            fillOpacity: 0.98,
            interactive: false
        }).addTo(map);
    } else {
        shadowTipMarker.setLatLng(tipLatLng);
    }
}

function getSunriseSunsetAzimuths(lat, decl) {
    const latRad = Math.max(-89.99, Math.min(89.99, lat)) * DEG2RAD;
    const sinRefr = Math.sin(STANDARD_REFRACTION_ELEV_DEG * DEG2RAD);
    const cosHa = (sinRefr - Math.sin(latRad) * Math.sin(decl)) / (Math.cos(latRad) * Math.cos(decl));
    if (cosHa > 1 || cosHa < -1) {
        return null;
    }
    const haMax = Math.acos(cosHa);
    const rise = computeSunFromHourAngle(latRad, decl, -haMax);
    const set = computeSunFromHourAngle(latRad, decl, haMax);
    return {
        sunriseAz: rise.azimuthDeg,
        sunsetAz: set.azimuthDeg
    };
}

function getScreenCompassCenterAndRadius(lat, lon) {
    const ptCenter = map.latLngToContainerPoint(L.latLng(lat, lon));
    const size = map.getSize();
    const radiusPx = Math.max(
        95,
        Math.min(
            ptCenter.x - 16,
            size.x - ptCenter.x - 16,
            ptCenter.y - 16,
            size.y - ptCenter.y - 16
        )
    );
    return { ptCenter, radiusPx };
}

function pointFromScreenPolar(ptCenter, radiusPx, distFraction, bearingDeg) {
    const brng = bearingDeg * DEG2RAD;
    const r = radiusPx * distFraction;
    const px = ptCenter.x + r * Math.sin(brng);
    const py = ptCenter.y - r * Math.cos(brng);
    const ll = map.containerPointToLatLng(L.point(px, py));
    return [ll.lat, ll.lng];
}

function projectSunToScreenCompass(ptCenter, radiusPx, azimuthDeg, elevationDeg) {
    if (elevationDeg <= STANDARD_REFRACTION_ELEV_DEG) {
        return pointFromScreenPolar(ptCenter, radiusPx, 1, azimuthDeg);
    }
    const clampedElev = Math.min(90, elevationDeg);
    const radialFraction = 1 - (clampedElev / 90);
    return pointFromScreenPolar(ptCenter, radiusPx, radialFraction, azimuthDeg);
}

function buildScreenDayArc(centerLat, ptCenter, radiusPx, decl, steps = 120) {
    const latRad = Math.max(-89.99, Math.min(89.99, centerLat)) * DEG2RAD;
    const sinRefr = Math.sin(STANDARD_REFRACTION_ELEV_DEG * DEG2RAD);
    const cosHa = (sinRefr - Math.sin(latRad) * Math.sin(decl)) / (Math.cos(latRad) * Math.cos(decl));

    if (cosHa > 1) {
        return { points: [], azPts: [], sunriseAz: null, sunsetAz: null, isMidnightSun: false, isPolarNight: true };
    }

    if (cosHa < -1) {
        const pts = [];
        const azPts = [];
        for (let i = 0; i <= steps; i++) {
            const haRad = -Math.PI + (2 * Math.PI * i) / steps;
            const { azimuthDeg, elevationDeg } = computeSunFromHourAngle(latRad, decl, haRad);
            azPts.push(azimuthDeg);
            pts.push(projectSunToScreenCompass(ptCenter, radiusPx, azimuthDeg, elevationDeg));
        }
        return { points: pts, azPts, sunriseAz: null, sunsetAz: null, isMidnightSun: true, isPolarNight: false };
    }

    const haMax = Math.acos(cosHa);
    const pts = [];
    const azPts = [];
    let sunriseAz = 90;
    let sunsetAz = 270;

    for (let i = 0; i <= steps; i++) {
        const haRad = -haMax + (2 * haMax * i) / steps;
        const { azimuthDeg, elevationDeg } = computeSunFromHourAngle(latRad, decl, haRad);
        if (i === 0) sunriseAz = azimuthDeg;
        if (i === steps) sunsetAz = azimuthDeg;
        azPts.push(azimuthDeg);
        pts.push(projectSunToScreenCompass(ptCenter, radiusPx, azimuthDeg, elevationDeg));
    }

    return { points: pts, azPts, sunriseAz, sunsetAz, isMidnightSun: false, isPolarNight: false };
}

function buildScreenHorizonArc(ptCenter, radiusPx, azFrom, azTo, steps = 24) {
    const diff = ((azTo - azFrom + 540) % 360) - 180;
    const pts = [];
    for (let i = 0; i <= steps; i++) {
        const az = (azFrom + (diff * i) / steps + 360) % 360;
        pts.push(pointFromScreenPolar(ptCenter, radiusPx, 1, az));
    }
    return pts;
}

function getSubsolarPoint(date) {
    const n = getDayOfYearUTC(date);
    const utcHours = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600 + date.getUTCMilliseconds() / 3600000;
    const { decl, eqTime } = getSolarDeclinationAndEqTime(n + (utcHours - 12) / 24);
    const subLat = decl * RAD2DEG;
    let subLon = -15 * (utcHours - 12) - (eqTime / 4);
    subLon = ((subLon + 540) % 360) - 180;
    return { lat: subLat, lon: subLon };
}

function getTerminatorLatAtLon(lonDeg, subLatDeg, subLonDeg) {
    const latRad = subLatDeg * DEG2RAD;
    const dLonRad = (lonDeg - subLonDeg) * DEG2RAD;
    if (Math.abs(Math.sin(latRad)) < 1e-6) {
        return 0;
    }
    const tanLat = -Math.cos(dLonRad) / Math.tan(latRad);
    return Math.max(-89.9, Math.min(89.9, Math.atan(tanLat) * RAD2DEG));
}

function isPointInNight(latDeg, lonDeg, subLatDeg, subLonDeg) {
    const p1 = latDeg * DEG2RAD;
    const p2 = subLatDeg * DEG2RAD;
    const dp = (subLatDeg - latDeg) * DEG2RAD;
    const dl = (subLonDeg - lonDeg) * DEG2RAD;
    const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
    const angularDistDeg = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * RAD2DEG;
    return angularDistDeg > (90 - STANDARD_REFRACTION_ELEV_DEG);
}

function appendNightTerminatorToSunLayer(now) {
    if (!map || !sunGroup) return;
    const sub = getSubsolarPoint(now);
    const termLine = [];

    for (let lon = -180; lon <= 180; lon += 2) {
        termLine.push([getTerminatorLatAtLon(lon, sub.lat, sub.lon), lon]);
    }

    const northNight = isPointInNight(89.9, sub.lon, sub.lat, sub.lon);
    const poleLat = northNight ? 89.9 : -89.9;

    const nightPolyPts = [
        [poleLat, -180],
        ...termLine,
        [poleLat, 180]
    ];

    L.polygon(nightPolyPts, {
        color: '#38bdf8',
        weight: 1.5,
        opacity: 0.72,
        fillColor: '#0b1e36',
        fillOpacity: 0.42,
        interactive: false
    }).addTo(sunGroup);

    L.polyline(termLine, {
        color: '#7dd3fc',
        weight: 1.8,
        opacity: 0.88,
        dashArray: '4 4',
        interactive: false
    }).addTo(sunGroup);
}

function buildFullWidthHorizontalLine(latDeg, lonStep = 4) {
    const clampedLat = Math.max(-84.5, Math.min(84.5, latDeg));
    const pts = [];
    for (let lon = -180; lon <= 180; lon += lonStep) {
        pts.push([clampedLat, lon]);
    }
    if (pts[pts.length - 1][1] !== 180) {
        pts.push([clampedLat, 180]);
    }
    return pts;
}

function renderSunPositionOverlay() {
    if (!map || !sunGroup) return;
    sunGroup.clearLayers();
    if (!showSun || compassReplacesMap || !map._loaded) {
        updateStageCornerRiseSetBadges(false, null);
        return;
    }
    const mapSize = map.getSize();
    if (!mapSize || mapSize.x < 40 || mapSize.y < 40) return;

    const activeDate = getActiveDate();
    const sub = getSubsolarPoint(activeDate);
    const riseSetTimes = getSunriseSunsetTimesLocal(currentLat, currentLon, activeDate);
    updateStageCornerRiseSetBadges(true, riseSetTimes);

    appendNightTerminatorToSunLayer(activeDate);
    if (showMoonCompassAndBand) {
        appendMoonMarkerToSunLayer(activeDate);
    }

    const summerSolsticeLat = 23.439;
    L.polyline(buildFullWidthHorizontalLine(summerSolsticeLat), {
        color: '#facc15',
        weight: 2.2,
        opacity: 0.92,
        dashArray: '6 4',
        interactive: false
    }).addTo(sunGroup);

    L.marker([summerSolsticeLat, -158], {
        interactive: false,
        icon: L.divIcon({
            className: 'solstice-line-label',
            html: '☀️ Solstizio Estate (+23.4°)',
            iconSize: [135, 16],
            iconAnchor: [0, 8]
        })
    }).addTo(sunGroup);

    const currentSunLat = Math.max(-84.5, Math.min(84.5, sub.lat));
    L.polyline(buildFullWidthHorizontalLine(currentSunLat), {
        color: '#f97316',
        weight: 2.8,
        opacity: 0.96,
        interactive: false
    }).addTo(sunGroup);

    L.marker([currentSunLat, -158], {
        interactive: false,
        icon: L.divIcon({
            className: 'solstice-line-label',
            html: `🔸 Sole attuale (${sub.lat.toFixed(1)}°)`,
            iconSize: [130, 16],
            iconAnchor: [0, 8]
        })
    }).addTo(sunGroup);

    L.marker([currentSunLat, sub.lon], {
        icon: createSunMapIcon(true, MAP_BODY_SIZE),
        interactive: false,
        zIndexOffset: 760
    })
        .bindTooltip(
            `☀️ Posizione Sole: ${sub.lat.toFixed(2)}°, ${sub.lon.toFixed(2)}°`,
            { direction: 'top' }
        )
        .addTo(sunGroup);

    const winterSolsticeLat = -23.439;
    L.polyline(buildFullWidthHorizontalLine(winterSolsticeLat), {
        color: '#38bdf8',
        weight: 2.2,
        opacity: 0.92,
        dashArray: '6 4',
        interactive: false
    }).addTo(sunGroup);

    L.marker([winterSolsticeLat, -158], {
        interactive: false,
        icon: L.divIcon({
            className: 'solstice-line-label',
            html: '❄️ Solstizio Inverno (-23.4°)',
            iconSize: [142, 16],
            iconAnchor: [0, 8]
        })
    }).addTo(sunGroup);

    const center = [currentLat, currentLon];
    const { ptCenter, radiusPx } = getScreenCompassCenterAndRadius(currentLat, currentLon);
    const sun = computeSolarPosition(currentLat, currentLon, activeDate);
    const sunDayNow = isSunDayAtExactMinute(currentLat, currentLon, activeDate, sun);

    const horizonCirclePts = [];
    for (let deg = 0; deg <= 360; deg += 4) {
        horizonCirclePts.push(pointFromScreenPolar(ptCenter, radiusPx, 1, deg));
    }
    L.polygon(horizonCirclePts, {
        color: '#475569',
        weight: 2,
        opacity: 0.9,
        fillColor: 'rgba(254, 240, 138, 0.03)',
        fillOpacity: 0.04,
        interactive: false
    }).addTo(sunGroup);

    const northPt = pointFromScreenPolar(ptCenter, radiusPx, 1, 0);
    const eastPt = pointFromScreenPolar(ptCenter, radiusPx, 1, 90);
    const southPt = pointFromScreenPolar(ptCenter, radiusPx, 1, 180);
    const westPt = pointFromScreenPolar(ptCenter, radiusPx, 1, 270);

    L.polyline([northPt, southPt], {
        color: '#475569',
        weight: 1.2,
        opacity: 0.65,
        dashArray: '4 4',
        interactive: false
    }).addTo(sunGroup);

    L.polyline([westPt, eastPt], {
        color: '#475569',
        weight: 1.2,
        opacity: 0.65,
        dashArray: '4 4',
        interactive: false
    }).addTo(sunGroup);

    const cardinals = [
        { text: 'N', pt: pointFromScreenPolar(ptCenter, radiusPx, 1.05, 0) },
        { text: 'E', pt: pointFromScreenPolar(ptCenter, radiusPx, 1.05, 90) },
        { text: 'S', pt: pointFromScreenPolar(ptCenter, radiusPx, 1.05, 180) },
        { text: 'W', pt: pointFromScreenPolar(ptCenter, radiusPx, 1.05, 270) }
    ];
    cardinals.forEach(c => {
        L.marker(c.pt, {
            interactive: false,
            icon: L.divIcon({
                className: 'sun-cardinal-label',
                html: c.text,
                iconSize: [18, 16],
                iconAnchor: [9, 8]
            })
        }).addTo(sunGroup);
    });

    const juneDecl = 23.439 * DEG2RAD;
    const decDecl = -23.439 * DEG2RAD;
    const juneArc = buildScreenDayArc(currentLat, ptCenter, radiusPx, juneDecl, 120);
    const decArc = buildScreenDayArc(currentLat, ptCenter, radiusPx, decDecl, 120);

    const hasSolsticeBand =
        !juneArc.isPolarNight && !decArc.isPolarNight &&
        !juneArc.isMidnightSun && !decArc.isMidnightSun &&
        juneArc.sunriseAz !== null && decArc.sunriseAz !== null;

    if (hasSolsticeBand) {
        const westHorizonJoin = buildScreenHorizonArc(ptCenter, radiusPx, juneArc.sunsetAz, decArc.sunsetAz, 24);
        const eastHorizonJoin = buildScreenHorizonArc(ptCenter, radiusPx, decArc.sunriseAz, juneArc.sunriseAz, 24);

        const bandPolygon = [
            ...juneArc.points,
            ...westHorizonJoin,
            ...[...decArc.points].reverse(),
            ...eastHorizonJoin
        ];

        L.polygon(bandPolygon, {
            color: '#eab308',
            weight: 1.2,
            opacity: 0.7,
            fillColor: '#facc15',
            fillOpacity: 0.24,
            interactive: false
        }).addTo(sunGroup);
    }

    const todayDayOfYear = getDayOfYearUTC(activeDate);
    const { decl: todayDecl } = getSolarDeclinationAndEqTime(todayDayOfYear);
    const todayArc = buildScreenDayArc(currentLat, ptCenter, radiusPx, todayDecl, 120);

    if (todayArc.isMidnightSun) {
        L.polygon(horizonCirclePts, {
            color: '#14b8a6',
            weight: 1.2,
            opacity: 0.72,
            fillColor: '#2dd4bf',
            fillOpacity: 0.24,
            interactive: false
        }).addTo(sunGroup);
    } else if (!todayArc.isPolarNight && todayArc.azPts && todayArc.azPts.length > 1) {
        const outerSectorPts = todayArc.azPts.map((az) => pointFromScreenPolar(ptCenter, radiusPx, 1, az));
        L.polygon([center, ...outerSectorPts], {
            color: '#14b8a6',
            weight: 1.2,
            opacity: 0.72,
            fillColor: '#2dd4bf',
            fillOpacity: 0.26,
            interactive: false
        }).addTo(sunGroup);
    }

    if (juneArc.points.length > 1) {
        L.polyline(juneArc.points, {
            color: '#eab308',
            weight: 2.2,
            opacity: 0.92,
            interactive: false
        }).addTo(sunGroup);
    }

    if (decArc.points.length > 1) {
        L.polyline(decArc.points, {
            color: '#f59e0b',
            weight: 2.2,
            opacity: 0.92,
            interactive: false
        }).addTo(sunGroup);
    }

    const riseSet = getSunriseSunsetAzimuths(currentLat, todayDecl);

    if (riseSet) {
        const sunrisePt = pointFromScreenPolar(ptCenter, radiusPx, 1, riseSet.sunriseAz);
        const sunsetPt = pointFromScreenPolar(ptCenter, radiusPx, 1, riseSet.sunsetAz);

        L.polyline([center, sunrisePt], {
            color: '#fb923c',
            weight: 2.2,
            opacity: 0.9,
            interactive: false
        }).addTo(sunGroup);

        L.polyline([center, sunsetPt], {
            color: '#fb923c',
            weight: 2.2,
            opacity: 0.9,
            interactive: false
        }).addTo(sunGroup);
    }

    if (todayArc.points.length > 1) {
        L.polyline(todayArc.points, {
            color: '#f97316',
            weight: 2.8,
            opacity: 0.95,
            interactive: false
        }).addTo(sunGroup);
    }

    const localOffsetHours = getLocalOffsetHoursForMap(currentLat, currentLon, activeDate);
    const sampleHours = [0, 3, 6, 9, 12, 15, 18, 21];

    sampleHours.forEach((localHour) => {
        const utcH = ((localHour - localOffsetHours) % 24 + 24) % 24;
        const hPos = computeSolarPositionForUtcHours(currentLat, currentLon, utcH, todayDayOfYear);
        if (!hPos.isUp) return;

        const ptOnCurve = projectSunToScreenCompass(ptCenter, radiusPx, hPos.azimuthDeg, hPos.elevationDeg);

        L.circleMarker(ptOnCurve, {
            radius: 4.5,
            color: '#7c2d12',
            weight: 1.5,
            fillColor: '#fde047',
            fillOpacity: 1,
            interactive: false
        }).addTo(sunGroup);

        L.marker(ptOnCurve, {
            interactive: false,
            icon: L.divIcon({
                className: 'sun-hour-label',
                html: String(localHour),
                iconSize: [28, 18],
                iconAnchor: [14, -6]
            })
        }).addTo(sunGroup);
    });

    const sunCurrentPt = projectSunToScreenCompass(
        ptCenter,
        radiusPx,
        sun.azimuthDeg,
        sun.elevationDeg
    );

    L.polyline([center, sunCurrentPt], {
        color: sunDayNow ? '#ef4444' : '#cbd5e1',
        weight: 2.8,
        opacity: 0.96,
        interactive: false
    }).addTo(sunGroup);

    L.marker(sunCurrentPt, {
        icon: createSunMapIcon(sunDayNow, MAP_BODY_SIZE),
        interactive: false,
        zIndexOffset: 810
    })
        .bindTooltip(
            `☀️ Azimut: ${sun.azimuthDeg.toFixed(1)}° • Altitudine: ${sun.elevationDeg.toFixed(1)}°${sunDayNow ? '' : ' (Notte)'}`,
            { direction: 'top' }
        )
        .addTo(sunGroup);

    appendMoonCompassAndBandToSunLayer(center, ptCenter, radiusPx, activeDate);
}
