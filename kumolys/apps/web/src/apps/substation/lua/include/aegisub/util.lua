-- Copyright (c) 2005-2010, Niels Martin Hansen, Rodrigo Braz Monteiro
-- Copyright (c) 2013, Thomas Goyne <plorkyeran@aegisub.org>
--
-- Permission to use, copy, modify, and distribute this software for any
-- purpose with or without fee is hereby granted, provided that the above
-- copyright notice and this permission notice appear in all copies.
--
-- THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
-- WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
-- MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
-- ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
-- WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
-- ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
-- OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
--
-- Kumolys : réécriture en Lua 5.1 du module `aegisub.util` (à l'origine en MoonScript), même
-- comportement, sans dépendance native.

local sformat, select, tonumber, type, pairs, error = string.format, select, tonumber, type, pairs, error

local function check(kind, v, fname)
  if type(v) ~= kind then
    error(sformat("bad argument #1 to '%s' (%s expected, got %s)", fname, kind, type(v)), 3)
  end
end

local util = {}

function util.copy(tbl)
  check('table', tbl, 'copy')
  local r = {}
  for k, v in pairs(tbl) do r[k] = v end
  return r
end

function util.deep_copy(tbl)
  check('table', tbl, 'deep_copy')
  local seen = {}
  local function copy(val)
    if type(val) ~= 'table' then return val end
    if seen[val] then return seen[val] end
    local result = {}
    seen[val] = result
    for k, v in pairs(val) do result[k] = copy(v) end
    return result
  end
  return copy(tbl)
end

function util.ass_color(r, g, b) return sformat('&H%02X%02X%02X&', b, g, r) end
function util.ass_alpha(a) return sformat('&H%02X&', a) end
function util.ass_style_color(r, g, b, a) return sformat('&H%02X%02X%02X%02X', a, b, g, r) end

function util.extract_color(s)
  check('string', s, 'extract_color')
  local a, b, g, r = s:match('&H(%x%x)(%x%x)(%x%x)(%x%x)')
  if a then return tonumber(r, 16), tonumber(g, 16), tonumber(b, 16), tonumber(a, 16) end
  b, g, r = s:match('&H(%x%x)(%x%x)(%x%x)&')
  if b then return tonumber(r, 16), tonumber(g, 16), tonumber(b, 16), 0 end
  a = s:match('&H(%x%x)&')
  if a then return 0, 0, 0, tonumber(a, 16) end
  r, g, b, a = s:match('#(%x%x)(%x?%x?)(%x?%x?)(%x?%x?)')
  if r then
    return tonumber(r, 16), tonumber(g, 16) or 0, tonumber(b, 16) or 0, tonumber(a, 16) or 0
  end
end

function util.alpha_from_style(scolor)
  check('string', scolor, 'alpha_from_style')
  return util.ass_alpha(select(4, util.extract_color(scolor)))
end

function util.color_from_style(scolor)
  check('string', scolor, 'color_from_style')
  local r, g, b = util.extract_color(scolor)
  return util.ass_color(r or 0, g or 0, b or 0)
end

function util.clamp(val, min, max)
  if val < min then return min elseif val > max then return max else return val end
end

function util.HSV_to_RGB(H, S, V)
  local r, g, b = 0, 0, 0
  if S == 0 then
    r = util.clamp(V * 255, 0, 255)
    g, b = r, r
  else
    H = math.abs(H) % 360
    local Hi = math.floor(H / 60)
    local f = H / 60.0 - Hi
    local p = V * (1 - S)
    local q = V * (1 - f * S)
    local t = V * (1 - (1 - f) * S)
    if Hi == 0 then r, g, b = V * 255.0, t * 255.0, p * 255.0
    elseif Hi == 1 then r, g, b = q * 255.0, V * 255.0, p * 255.0
    elseif Hi == 2 then r, g, b = p * 255.0, V * 255.0, t * 255.0
    elseif Hi == 3 then r, g, b = p * 255.0, q * 255.0, V * 255.0
    elseif Hi == 4 then r, g, b = t * 255.0, p * 255.0, V * 255.0
    elseif Hi == 5 then r, g, b = V * 255.0, p * 255.0, q * 255.0
    else error('math.floor(H % 360 / 60) should be [0, 6), is ' .. tostring(Hi) .. '?') end
  end
  return r, g, b
end

function util.HSL_to_RGB(H, S, L)
  local r, g, b
  H = math.abs(H) % 360
  S = util.clamp(S, 0, 1)
  L = util.clamp(L, 0, 1)
  if S == 0 then
    r, g, b = L, L, L
  else
    local Q
    if L < 0.5 then Q = L * (1.0 + S) else Q = L + S - (L * S) end
    local P = 2.0 * L - Q
    local Hk = H / 360
    local Tr, Tg, Tb
    if Hk < 1 / 3 then Tr, Tg, Tb = Hk + 1 / 3, Hk, Hk + 2 / 3
    elseif Hk > 2 / 3 then Tr, Tg, Tb = Hk - 2 / 3, Hk, Hk - 1 / 3
    else Tr, Tg, Tb = Hk + 1 / 3, Hk, Hk - 1 / 3 end
    local function get_component(T)
      if T < 1 / 6 then return P + ((Q - P) * 6.0 * T)
      elseif 1 / 6 <= T and T < 1 / 2 then return Q
      elseif 1 / 2 <= T and T < 2 / 3 then return P + ((Q - P) * (2 / 3 - T) * 6.0)
      else return P end
    end
    r, g, b = get_component(Tr), get_component(Tg), get_component(Tb)
  end
  return math.floor(r * 255 + 0.5), math.floor(g * 255 + 0.5), math.floor(b * 255 + 0.5)
end

function util.trim(s) return (s:gsub('^%s*(.-)%s*$', '%1')) end

function util.headtail(s)
  local a, _, head, tail = s:find('(.-)%s+(.*)')
  if a then return head, tail end
  return s, ''
end

function util.words(s)
  return function()
    if s == '' then return end
    local head, tail = util.headtail(s)
    s = tail
    return head
  end
end

function util.interpolate(pct, min, max)
  if pct <= 0 then return min elseif pct >= 1 then return max end
  return pct * (max - min) + min
end

function util.interpolate_color(pct, first, last)
  local r1, g1, b1 = util.extract_color(first)
  local r2, g2, b2 = util.extract_color(last)
  return util.ass_color(util.interpolate(pct, r1, r2), util.interpolate(pct, g1, g2), util.interpolate(pct, b1, b2))
end

function util.interpolate_alpha(pct, first, last)
  return util.ass_alpha(util.interpolate(pct, select(4, util.extract_color(first)), select(4, util.extract_color(last))))
end

return util
