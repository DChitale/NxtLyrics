-- Small JSON decoder for Lua 5.1. Raw strings and decoded escapes use UTF-8.
local Json = {null = {}}
local escapes = {['"'] = '"', ['\\'] = '\\', ['/'] = '/',
    b = '\b', f = '\f', n = '\n', r = '\r', t = '\t'}

local function utf8(n)
    if n < 0x80 then return string.char(n) end
    if n < 0x800 then return string.char(0xc0 + math.floor(n / 64), 0x80 + n % 64) end
    if n < 0x10000 then
        return string.char(0xe0 + math.floor(n / 4096), 0x80 + math.floor(n / 64) % 64, 0x80 + n % 64)
    end
    return string.char(0xf0 + math.floor(n / 262144), 0x80 + math.floor(n / 4096) % 64,
        0x80 + math.floor(n / 64) % 64, 0x80 + n % 64)
end

function Json.decode(text)
    local at, value = 1
    if text:sub(1, 3) == '\239\187\191' then at = 4 end
    local function fail()
        error('Invalid JSON at byte ' .. at, 0)
    end
    local function space()
        at = text:find('[^ \t\r\n]', at) or #text + 1
    end
    local function hex()
        local part = text:sub(at, at + 3)
        if not part:match('^%x%x%x%x$') then fail() end
        at = at + 4
        return tonumber(part, 16)
    end
    local function quoted()
        at = at + 1
        local parts = {}
        while true do
            local stop = text:find('[%z\1-\31"\\]', at)
            if not stop then fail() end
            parts[#parts + 1] = text:sub(at, stop - 1)
            local token = text:sub(stop, stop)
            at = stop + 1
            if token == '"' then return table.concat(parts) end
            if token ~= '\\' then fail() end
            local escape = text:sub(at, at)
            at = at + 1
            if escape == 'u' then
                local code = hex()
                if code >= 0xd800 and code <= 0xdbff then
                    if text:sub(at, at + 1) ~= '\\u' then fail() end
                    at = at + 2
                    local low = hex()
                    if low < 0xdc00 or low > 0xdfff then fail() end
                    code = 0x10000 + (code - 0xd800) * 1024 + low - 0xdc00
                elseif code >= 0xdc00 and code <= 0xdfff then
                    fail()
                end
                parts[#parts + 1] = utf8(code)
            else
                if not escapes[escape] then fail() end
                parts[#parts + 1] = escapes[escape]
            end
        end
    end
    local function container(object, depth)
        local result, close = {}, object and '}' or ']'
        at = at + 1
        space()
        if text:sub(at, at) == close then at = at + 1; return result end
        while true do
            local key = #result + 1
            if object then
                if text:sub(at, at) ~= '"' then fail() end
                key = quoted()
                space()
                if text:sub(at, at) ~= ':' then fail() end
                at = at + 1
            end
            result[key] = value(depth + 1)
            space()
            local token = text:sub(at, at)
            at = at + 1
            if token == close then return result end
            if token ~= ',' then fail() end
            space()
        end
    end
    value = function(depth)
        if depth > 64 then fail() end
        space()
        local token = text:sub(at, at)
        if token == '"' then return quoted() end
        if token == '{' or token == '[' then return container(token == '{', depth) end
        if text:sub(at, at + 3) == 'true' then at = at + 4; return true end
        if text:sub(at, at + 4) == 'false' then at = at + 5; return false end
        if text:sub(at, at + 3) == 'null' then at = at + 4; return Json.null end
        local numeric = text:match('^-?%d+%.?%d*[eE][+-]?%d+', at) or text:match('^-?%d+%.?%d*', at)
        if not numeric or numeric:match('^-?0%d') or numeric:match('%.[eE]') or numeric:sub(-1) == '.' then
            fail()
        end
        at = at + #numeric
        return tonumber(numeric)
    end
    local result = value(0)
    space()
    if at <= #text then fail() end
    return result
end

return Json
