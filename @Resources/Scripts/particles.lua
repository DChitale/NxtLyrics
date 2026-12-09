local Particles = {}
Particles.__index = Particles

local meter = 'MeterParticles'
local lyric = 'MeterPrevious'
local centerY = 24

local function ease(value)
    value = math.max(0, math.min(1, value))
    return value * value * (3 - 2 * value)
end

Particles.ease = ease

local function glowGradient(head, spread, strength, opacity)
    local stops = {'GradientColor1', '180'}
    local function stop(position)
        local distance = (position - head) / spread
        local glow = strength * ease(1 - math.abs(distance))
        local remaining = opacity * ease(0.72 + distance)
        stops[#stops + 1] = ('%d,%d,%d,%d ; %.4f'):format(
            math.floor(176 + 79 * glow), math.floor(182 + 73 * glow), math.floor(200 + 55 * glow),
            math.floor(255 * remaining + 0.5), position)
    end

    stop(0)
    for i = -6, 6 do
        local position = head + spread * i / 6
        if position > 0.0001 and position < 0.9999 then stop(position) end
    end
    stop(1)
    return table.concat(stops, ' | ')
end

function Particles.new(skin, width, count, wind)
    if width <= 108 or count < 1 then return nil end
    local dots = {}
    for i = 1, math.min(120, math.floor(count)) do
        dots[i] = {
            option = 'Shape' .. (i + 1),
            distance = math.random(),
            rise = 2 + math.random() * 7,
            radius = 0.5 + math.random() * 1.15,
            brightness = 104 + math.random() * 124,
            phase = math.random() * 2 * math.pi
        }
    end
    return setmetatable({
        skin = skin, width = width, dots = dots, shapes = {},
        sweepMs = 940 / math.max(0.25, math.min(3, wind))
    }, Particles)
end

local function setShape(self, option, value)
    if self.shapes[option] == value then return end
    self.shapes[option] = value
    self.skin:Bang('!SetOption', meter, option, value)
end

function Particles:draw(progress, width, opacity)
    width = math.min(width, self.width - 108)
    if width < 1 then return self:hide() end
    if self.progress == progress and self.lineWidth == width and self.opacity == opacity then return false end
    self.progress, self.lineWidth, self.opacity = progress, width, opacity

    local spread = math.min(0.38, 32 / width + 0.09)
    local head = -spread + (1 + 2 * spread) * ease(progress)
    local strength = ease(progress * 7) * ease((1 - progress) * 6)
    local left = (self.width - width) / 2
    local position = head * width

    self.skin:Bang('!SetOption', lyric, 'InlineSetting', glowGradient(head, spread, strength, opacity))
    self.skin:Bang('!UpdateMeter', lyric)

    local glow = math.floor(176 * strength * ease(position / 20) * ease((width - position) / 20))
    local glowWidth = math.max(1, math.min(37, 0.36 * width))
    setShape(self, 'Shape', ('Ellipse %.1f,%d,%.1f,17 | Fill RadialGradient SweepGlow | StrokeWidth 0')
        :format(left + position, centerY, glowWidth))
    setShape(self, 'SweepGlow', ('0,0 | 198,223,255,%d ; 0 | 183,214,255,%d ; 0.36 | 169,206,255,%d ; 0.7 | 169,206,255,0 ; 1')
        :format(glow, math.floor(glow * 0.6), math.floor(glow * 0.17)))

    local trail = math.min(70, width * 0.45)
    for _, dot in ipairs(self.dots) do
        local relative = position - dot.distance * trail
        local phase = dot.phase + progress * 3
        local edge = ease(relative / 10) * ease((width - relative) / 10)
        local y = centerY + math.sin(phase) * dot.rise * (0.45 + dot.distance)
        local alpha = math.floor(dot.brightness * (1 - 0.65 * dot.distance) * edge * strength)
        local shape = 'Ellipse 0,0,1 | Fill Color 0,0,0,0 | StrokeWidth 0'
        if alpha > 0 then
            shape = ('Ellipse %.2f,%.2f,%.2f | Fill Color 229,241,255,%d | StrokeWidth 0')
                :format(left + relative, y, dot.radius, alpha)
        end
        setShape(self, dot.option, shape)
    end
    self.skin:Bang('!UpdateMeter', meter)
    if not self.visible then
        self.visible = true
        self.skin:Bang('!ShowMeter', meter)
    end
    return true
end

function Particles:hide()
    if not self.visible then return false end
    self.visible, self.progress = false, nil
    self.skin:Bang('!HideMeter', meter)
    self.skin:Bang('!SetOption', lyric, 'InlineSetting', 'None')
    self.skin:Bang('!UpdateMeter', lyric)
    return true
end

return Particles
