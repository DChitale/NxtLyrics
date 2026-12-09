-- Readable Hindi spellings for catalog fallback. Keep the original metadata
-- for the primary lookup, since Hindi titles may be indexed either way.
local consonants = {
    ['क'] = 'k', ['ख'] = 'kh', ['ग'] = 'g', ['घ'] = 'gh', ['ङ'] = 'ng',
    ['च'] = 'ch', ['छ'] = 'chh', ['ज'] = 'j', ['झ'] = 'jh', ['ञ'] = 'ny',
    ['ट'] = 't', ['ठ'] = 'th', ['ड'] = 'd', ['ढ'] = 'dh', ['ण'] = 'n',
    ['त'] = 't', ['थ'] = 'th', ['द'] = 'd', ['ध'] = 'dh', ['न'] = 'n',
    ['प'] = 'p', ['फ'] = 'ph', ['ब'] = 'b', ['भ'] = 'bh', ['म'] = 'm',
    ['य'] = 'y', ['र'] = 'r', ['ल'] = 'l', ['व'] = 'v', ['श'] = 'sh',
    ['ष'] = 'sh', ['स'] = 's', ['ह'] = 'h', ['ळ'] = 'l'
}
local vowels = {
    ['अ'] = 'a', ['आ'] = 'aa', ['इ'] = 'i', ['ई'] = 'i', ['उ'] = 'u', ['ऊ'] = 'u',
    ['ऋ'] = 'ri', ['ए'] = 'e', ['ऐ'] = 'ai', ['ओ'] = 'o', ['औ'] = 'au', ['ऑ'] = 'o'
}
local signs = {
    ['ा'] = 'a', ['ि'] = 'i', ['ी'] = 'i', ['ु'] = 'u', ['ू'] = 'u', ['ृ'] = 'ri',
    ['े'] = 'e', ['ै'] = 'ai', ['ो'] = 'o', ['ौ'] = 'au', ['ॉ'] = 'o', ['्'] = ''
}
local nukta = {
    ['क़'] = 'q', ['ख़'] = 'kh', ['ग़'] = 'gh', ['ज़'] = 'z',
    ['ड़'] = 'r', ['ढ़'] = 'rh', ['फ़'] = 'f', ['य़'] = 'y'
}
local function romanize(text)
    local segments, pending, changed = {}, nil, false
    for glyph in text:gmatch('[%z\1-\127\194-\244][\128-\191]*') do
        local consonant = consonants[glyph]
        if consonant then
            if pending then segments[#segments + 1] = 'a' end
            segments[#segments + 1] = consonant
            pending, changed = glyph, true
        elseif glyph == '़' and pending then
            segments[#segments] = nukta[pending .. glyph] or segments[#segments]
        elseif signs[glyph] then
            segments[#segments + 1] = signs[glyph]
            pending, changed = nil, true
        elseif vowels[glyph] or glyph == 'ं' or glyph == 'ँ' or glyph == 'ः' then
            if pending then segments[#segments + 1] = 'a' end
            segments[#segments + 1] = vowels[glyph] or (glyph == 'ः' and 'h' or 'n')
            pending, changed = nil, true
        elseif glyph ~= '‌' and glyph ~= '‍' then
            segments[#segments + 1] = glyph
            pending = nil
        end
    end
    if changed then return table.concat(segments) end
end

return romanize
