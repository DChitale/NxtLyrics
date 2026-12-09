local Sync, fetch, Particles, particles, previousMeter

local player = {}
local clock, trackKey
local rendered = {}
local offset, skinWidth, currentSize, sideSize, height
local previousScale = 1
local playing, nextPoll, nextIdle
local rowSpacing = 66 -- previous row anchor and distance between rows
local lyricSlots = {'Previous', 'Current', 'Next'}
local gapShapes = {'Shape', 'Shape2', 'Shape3'}
local minimumGapMs = 2000
local gapTime, gapAt = 0, nil
local slidingLine, slideElapsed, slideSample, slideAt

local function number(name, default)
    return tonumber(SKIN:GetVariable(name)) or default
end

local function trim(text)
    return (text:gsub('^%s+', ''):gsub('%s+$', ''))
end

local function cleanTitle(text)
    local function metadata(tag)
        tag = trim(tag:lower())
        return tag == 'lyrics' or tag == 'lyric video' or tag == 'official lyrics'
            or tag == 'lyrics video' or tag == 'official lyric video'
            or tag == 'official video' or tag == 'official music video'
            or tag == 'official audio' or tag:match('^feat[%.%s]') or tag:match('^ft[%.%s]')
            or tag:match('^featuring%s')
    end
    text = text:gsub('%b()', function(tag)
        return metadata(tag:sub(2, -2)) and '' or tag
    end):gsub('%b[]', function(tag)
        return metadata(tag:sub(2, -2)) and '' or tag
    end)
    text = text:gsub('%s+[Ff][Ee][Aa][Tt]%.?%s+.+$', '')
        :gsub('%s+[Ff][Tt]%.?%s+.+$', '')
        :gsub('%s+[Ff][Ee][Aa][Tt][Uu][Rr][Ii][Nn][Gg]%s+.+$', '')
    for _, separator in ipairs({' | ', ' - ', ' – ', ' — '}) do
        local at = text:find(separator, 1, true)
        while at do
            if metadata(text:sub(at + #separator)) then
                text = text:sub(1, at - 1)
                break
            end
            at = text:find(separator, at + #separator, true)
        end
    end
    return trim(text:gsub('%s%s+', ' '))
end

local function poll()
    SKIN:Bang('!UpdateMeasureGroup', 'Playback')
    local title = trim(player.Title:GetStringValue())
    local artist = trim(player.Artist:GetStringValue())
    local album = trim(player.Album:GetStringValue())
    local duration, state = player.Duration:GetValue(), player.State:GetValue()
    local name = player.Player:GetStringValue():lower()
    -- The extension labels this integration "YouTube Music".
    if name ~= 'youtube music' or title == '' or state == 0 then return nil end
    local cleaned = cleanTitle(title)
    return {
        title = cleaned ~= '' and cleaned or title,
        artist = artist, album = album, duration = duration, state = state,
        seconds = player.Position:GetValue(),
        key = table.concat({title, artist, album, tostring(duration)}, '\0')
    }
end

local function set(meter, option, value)
    local options = rendered[meter] or {}
    if options[option] == value then return false end
    rendered[meter] = options
    options[option] = value
    SKIN:Bang('!SetOption', meter, option, tostring(value))
    return true
end

local function fontSize(text, size)
    -- Approximate unwrapped width before allowing up to two display rows.
    local points = 0
    for glyph in text:gmatch('[%z\1-\127\194-\244][\128-\191]*') do
        if glyph:match('^[ilI., !\']$') then
            points = points + 0.30
        elseif glyph:match('^[MWmw]$') or #glyph > 1 then
            points = points + 0.82
        else
            points = points + 0.58
        end
    end
    local pixels = points * size * 1.333
    if pixels <= skinWidth - 108 then return size end
    local maxTwoRowSize = math.floor(height * 0.31)
    return math.max(10, math.min(size, maxTwoRowSize, math.floor(size * (skinWidth - 108) * 1.78 / pixels)))
end

local function move(meter, shift)
    return set(meter, 'TransformationMatrix', ('1;0;0;1;0;%.2f'):format(shift))
end

local function resizePrevious(meter, progress)
    local scale = 1 + (previousScale - 1) * progress
    -- Scale around the lyric anchor while moving it from the center to the upper row.
    local x = math.floor(skinWidth / 2) * (1 - scale)
    local centerY = rowSpacing * (2 - progress)
    local y = centerY - rowSpacing * scale
    local matrix = ('%.5f;0;0;%.5f;%.3f;%.3f'):format(scale, scale, x, y)
    return set(meter, 'TransformationMatrix', matrix)
end

local function renderGap(alpha, now, outgoingSlide)
    local meter = 'MeterGapDots'
    local visible = alpha and alpha > 0
    local changed = set(meter, 'Hidden', visible and 0 or 1)
    if visible then
        if now and gapAt then gapTime = gapTime + now - gapAt end
        local shift = outgoingSlide and rowSpacing * (1 - outgoingSlide) or 0
        changed = move(meter, shift) or changed
        for i, option in ipairs(gapShapes) do
            local phase = (gapTime - (i - 1) * 0.13) % 1.2
            local lift = phase < 0.58 and math.sin(math.pi * phase / 0.58)^2 or 0
            local shape = ('Ellipse %d,%.2f,2.5 | Fill Color 244,246,255,%d | StrokeWidth 0')
                :format(8 + (i - 1) * 10, 12 - 6 * lift, math.floor(255 * alpha * (0.55 + 0.45 * lift) + 0.5))
            changed = set(meter, option, shape) or changed
        end
    else
        gapTime = 0
    end
    gapAt = visible and now or nil
    if changed then SKIN:Bang('!UpdateMeter', meter) end
end

local function wordGlow(progress, alpha)
    local head = 1.36 * progress - 0.14
    local left, right = head - 0.22, head + 0.14
    local stops = {'GradientColor1', '180'}
    local function stop(position)
        local trail = Particles.ease((position - left) / (head - left))
        local fade = Particles.ease((position - head) / (right - head))
        stops[#stops + 1] = ('%d,%d,%d,%d ; %.4f'):format(
            math.floor(255 - 79 * fade + 0.5), math.floor(255 - 40 * trail - 33 * fade + 0.5),
            math.floor(255 - 143 * trail + 88 * fade + 0.5), alpha, position)
    end
    stop(0)
    for _, position in ipairs({left, head, right}) do
        if position > 0.0001 and position < 0.9999 then stop(position) end
    end
    stop(1)
    return table.concat(stops, ' | ')
end

local function render(previous, current, following, entry, ms, previousAlpha, currentAlpha, slide, outgoingSlide)
    local texts = {previous and previous.text or '', slide and '' or current, following}
    local incomingShift = outgoingSlide and rowSpacing * (1 - outgoingSlide) or 0
    local wordMode = entry and entry.words ~= nil
    for i, slot in ipairs(lyricSlots) do
        local name = 'Meter' .. slot
        local text = texts[i]
        local changed = set(name, 'Text', text)
        if changed then
            local size = fontSize(text, slot == 'Next' and sideSize or currentSize)
            set(name, 'FontSize', size)
            if slot == 'Previous' then previousScale = fontSize(text, sideSize) / math.max(1, size) end
        end
        if slot == 'Previous' then
            local progress = slide or outgoingSlide or 1
            changed = resizePrevious(name, progress) or changed
            local brightness = 1 - progress
            local wordHighlight = previous and previous.words ~= nil
            local color = ('%d,%d,%d,%d'):format(
                math.floor(176 + (wordHighlight and 79 or 68) * brightness + 0.5),
                math.floor(182 + (wordHighlight and 73 or 64) * brightness + 0.5),
                math.floor(200 + 55 * brightness + 0.5), previousAlpha or 255)
            changed = set(name, 'FontColor', color) or changed
        elseif slot == 'Current' then
            changed = move(name, incomingShift) or changed
            local color = wordMode and '176,182,200,' or '244,246,255,'
            local alpha = currentAlpha or 255
            changed = set(name, 'FontColor', color .. alpha) or changed
            local cutoff, wordEnd, progress
            if wordMode then
                cutoff, wordEnd, progress = Sync.wordProgress(entry, ms)
                changed = set(name, 'InlineSetting', 'Color | 255,255,255,' .. alpha) or changed
            end
            changed = set(name, 'InlinePattern', wordMode and Sync.pattern(text, cutoff) or '(?!)') or changed
            changed = set(name, 'InlineSetting2', wordEnd and wordGlow(progress, alpha) or 'None') or changed
            changed = set(name, 'InlinePattern2', wordEnd and Sync.pattern(text, cutoff, wordEnd) or '(?!)') or changed
        elseif slot == 'Next' then
            changed = move(name, entry and incomingShift or 0) or changed
        end
        if changed then SKIN:Bang('!UpdateMeter', name) end
    end
end

local function place(force)
    if force or number('AutoPosition', 1) == 1 then
        local right = number('WORKAREAX', 0) + number('WORKAREAWIDTH', 1920)
        local bottom = number('WORKAREAY', 0) + number('WORKAREAHEIGHT', 1080)
        SKIN:MoveWindow(right - number('SkinW', 680) - number('RightMargin', 36),
            bottom - number('SkinH', 264) - number('BottomMargin', 26))
    end
end

local function initialize()
    local scripts = SKIN:GetVariable('@') .. 'Scripts/'
    Sync = dofile(scripts .. 'sync.lua')
    fetch = dofile(scripts .. 'fetch.lua').new(SKIN, dofile(scripts .. 'json.lua'), Sync,
        dofile(scripts .. 'romanize.lua'))
    offset = number('OffsetMs', 0)
    skinWidth, currentSize, sideSize = number('SkinW', 680), number('CurrentSize', 28), number('SideSize', 16)
    height = 57
    Particles = dofile(scripts .. 'particles.lua')
    if number('EnableParticles', 1) == 1 then
        particles = Particles.new(SKIN, skinWidth,
            number('ParticleCount', 42), number('WindSpeed', 1))
        previousMeter = SKIN:GetMeter('MeterPrevious')
    end
    for _, name in ipairs({'Player', 'Title', 'Artist', 'Album', 'Duration', 'Position', 'State'}) do
        player[name] = SKIN:GetMeasure('Measure' .. name)
    end
    clock, nextPoll, nextIdle = {}, 0, 0
end

local function curlDone()
    fetch:curlDone(os.clock())
end

local function slideDuration(line)
    return math.min(280, (line.finish - line.start) * 0.45)
end

local function displayEnd(line, nextStart)
    local gap = nextStart - line.finish
    return gap > 0 and gap < minimumGapMs and nextStart or line.finish
end

local function slideProgress(line, ms, start, finish, now)
    local sample = ms - start
    local elapsed = sample
    if line == slidingLine and sample >= slideSample then
        -- Keep the motion going between the player's rounded position samples.
        local frameMs = now and slideAt and (now - slideAt) * 1000 or 0
        elapsed = math.max(sample, slideElapsed + frameMs)
    end
    slidingLine, slideElapsed, slideSample, slideAt = line, elapsed, sample, now
    return Particles.ease(elapsed / (finish - start))
end

local function transition(previous, current, ms, nextStart, now)
    local currentOpacity = current and Particles.ease((ms - current.start)
        / math.min(120, (current.finish - current.start) * 0.2)) or 1
    local slideStart, currentEnd
    if current then
        currentEnd = displayEnd(current, nextStart)
        slideStart = currentEnd
        if not current.words and currentEnd == current.finish then
            slideStart = currentEnd - slideDuration(current)
        end
    end

    local previousSettles
    if previous then
        local previousEnd = displayEnd(previous, current and current.start or nextStart)
        if previous.words or previousEnd > previous.finish then
            previousSettles = math.min(previousEnd + slideDuration(previous), slideStart or math.huge)
            if ms >= previousEnd and ms < previousSettles then
                local slide = slideProgress(previous, ms, previousEnd, previousSettles, now)
                local gapOpacity = Particles.ease((slide - 0.5) * 2)
                return 1, current and currentOpacity or gapOpacity, nil, nil, slide
            end
        end
    end
    if not current then return 1, 1 end

    if slideStart < currentEnd and ms >= slideStart then
        local slide = slideProgress(current, ms, slideStart, currentEnd, now)
        return 1, 0, nil, slide
    end
    if not previous then return 1, currentOpacity end

    local available = slideStart - math.max(current.start, previousSettles or current.start)
    local lead = math.min(particles and particles.sweepMs or 230, available)
    if lead <= 0 then return 1, currentOpacity end
    local sweep = 1 - (slideStart - ms) / lead
    return particles and 1 or Particles.ease(1 - sweep), currentOpacity, sweep
end

local track
local function step(now)
    if now >= nextPoll then
        track = poll()
        nextPoll = now + 0.065
        local key = track and track.key
        if key ~= trackKey then
            trackKey, clock, slidingLine = key, {}, nil
            fetch:change(track, now)
        end
    end
    if not track then
        render(nil, 'Waiting for the beat to drop :)', '')
        renderGap()
        if particles then particles:hide() end
        return false
    end
    local ms, sought = Sync.position(clock, track.seconds, track.state, now, track.duration)
    fetch:tick(now)
    local lyrics = fetch.result
    local adjusted = ms + offset
    if type(lyrics) ~= 'table' then
        render(nil, lyrics or 'Loading lyrics...', '')
        renderGap()
        if particles then particles:hide() end
        return track.state == 1
    end

    local lines = lyrics.lines
    local active, passed = Sync.locate(lines, adjusted)
    local before = Sync.neighbor(lines, active and active - 1 or passed, -1)
    local after = Sync.neighbor(lines, passed + 1, 1)
    local following = lines[after]
    local gapEnd = following and following.start or track.duration * 1000
    local previous = lines[before]
    if not active and previous and adjusted < displayEnd(previous, gapEnd) then
        -- Keep the completed line centered until the next lyric's timestamp.
        active = before
        previous = lines[Sync.neighbor(lines, before - 1, -1)]
    end
    local entry = lines[active]
    local animationTime = track.state == 1 and now or nil
    if sought then slidingLine = nil end
    local previousOpacity, currentOpacity, sweep, slide, outgoingSlide =
        transition(previous, entry, adjusted, gapEnd, animationTime)
    if not slide and not outgoingSlide then slidingLine = nil end
    if particles and (not sweep or sweep <= 0) then particles:hide() end
    local upper = slide and entry or previous
    render(upper, entry and entry.text or '',
        following and following.text or '', entry, adjusted,
        math.floor(255 * previousOpacity + 0.5), math.floor(255 * currentOpacity + 0.5), slide, outgoingSlide)
    local gapStart = previous and previous.finish or 0
    local showGap = not entry and adjusted >= gapStart and adjusted < gapEnd
        and (lyrics.instrumental or gapEnd - gapStart >= minimumGapMs)
    renderGap(showGap and currentOpacity, animationTime, outgoingSlide)
    if particles and sweep and sweep > 0 then
        particles:draw(sweep, previousMeter:GetW() * previousScale, previousOpacity)
    end
    return track.state == 1
end

local function update()
    local now = os.clock()
    if playing or now >= nextIdle then
        playing = step(now)
        nextIdle = now + 0.16
    end
    return 0
end

return {initialize = initialize, update = update, place = place, curlDone = curlDone}
