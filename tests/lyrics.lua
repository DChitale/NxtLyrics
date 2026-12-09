-- Run from the project root with lua tests/lyrics.lua.
local Sync = dofile('@Resources/Scripts/sync.lua')
local Fetch = dofile('@Resources/Scripts/fetch.lua')
local Json = dofile('@Resources/Scripts/json.lua')

local response = Sync.fromClashgram({lines = {
    {start = 0, text = 'First', words = {{text = 'First', start = 0, ['end'] = 800}}},
    {start = 5000, text = 'Second'}
}}, 8000)
assert(response.lines[1].finish == 800)
assert(Sync.locate(response.lines, 799) == 1)
assert(Sync.locate(response.lines, 800) == nil)
assert(Sync.locate(response.lines, 5000) == 2)

local skin = {GetVariable = function() return '' end, Bang = function() end}
local fetch = Fetch.new(skin, Json, Sync, function() return nil end)
local track = {title = 'Song', artist = 'Artist', album = '', duration = 180}
local results = {
    {trackName = 'Song', artistName = 'Other', duration = 180, instrumental = true},
    {trackName = 'Song', artistName = 'Artist', duration = 180, instrumental = true}
}
assert(fetch:searchResult({results[1]}, track) == nil)
assert(fetch:searchResult(results, track).instrumental)

-- Exercise request completion without contacting the providers or touching disk.
local raw
io.open = function()
    return {read = function() return raw end, close = function() end}
end
os.remove = function() end
local function respond(now, provider, status, body)
    fetch:tick(now)
    assert(fetch.request and fetch.request.provider == provider)
    raw = 'HTTP/1.1 ' .. status .. '\r\n\r\n' .. (body or '')
    fetch:curlDone(now)
end

fetch:change(track, 0)
respond(1, 'clash', 503)
respond(2, 'lrc', 503)
assert(fetch.result == 'Lyrics unavailable')
fetch:tick(21)
assert(fetch.request == nil and fetch.plan.ready == 22)
-- Returning to the song during the cooldown must preserve its retry deadline.
fetch:change(nil, 21)
fetch:change(track, 21)
respond(22, 'clash', 200, '{"instrumental":true}')
assert(fetch.result.instrumental and fetch.plan == nil)
print('Passed lyric timing, instrumental matching, and lookup recovery.')
