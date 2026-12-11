-- Copyright (c) 2007, Niels Martin Hansen, Rodrigo Braz Monteiro
-- All rights reserved.
--
-- Redistribution and use in source and binary forms, with or without
-- modification, are permitted provided that the following conditions are met:
--
--   * Redistributions of source code must retain the above copyright notice,
--     this list of conditions and the following disclaimer.
--   * Redistributions in binary form must reproduce the above copyright notice,
--     this list of conditions and the following disclaimer in the documentation
--     and/or other materials provided with the distribution.
--   * Neither the name of the Aegisub Group nor the names of its contributors
--     may be used to endorse or promote products derived from this software
--     without specific prior written permission.
--
-- THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
-- AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
-- IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
-- ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE
-- LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR
-- CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF
-- SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS
-- INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
-- CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
-- ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE
-- POSSIBILITY OF SUCH DAMAGE.
--
-- Kumolys : réécriture en Lua 5.1 du module `aegisub.unicode` (à l'origine en MoonScript) ; les
-- changements de casse passent par l'application (module interne `aegisub.__impl`).

local case = (require "aegisub.__impl").unicode_case
local type, error = type, error

local function check(v, fname)
  if type(v) ~= 'string' then
    error(string.format("bad argument #1 to '%s' (string expected, got %s)", fname, type(v)), 3)
  end
end

local unicode = {}

function unicode.charwidth(s, i)
  check(s, 'charwidth')
  local b = s:byte(i or 1)
  if not b then return 1
  elseif b < 128 then return 1
  elseif b < 224 then return 2
  elseif b < 240 then return 3
  else return 4 end
end

function unicode.chars(s)
  check(s, 'chars')
  local curchar, i = 0, 1
  return function()
    if i > s:len() then return end
    local j = i
    curchar = curchar + 1
    i = i + unicode.charwidth(s, i)
    return s:sub(j, i - 1), curchar
  end
end

function unicode.len(s)
  check(s, 'len')
  local n = 0
  for _ in unicode.chars(s) do n = n + 1 end
  return n
end

function unicode.codepoint(s)
  check(s, 'codepoint')
  local b = s:byte(1)
  if b < 128 then return b end
  local res, w
  if b < 224 then res, w = b - 192, 2
  elseif b < 240 then res, w = b - 224, 3
  else res, w = b - 240, 4 end
  for i = 2, w do res = res * 64 + s:byte(i) - 128 end
  return res
end

function unicode.to_upper_case(s) check(s, 'to_upper_case') return case('upper', s) end
function unicode.to_lower_case(s) check(s, 'to_lower_case') return case('lower', s) end
function unicode.to_fold_case(s) check(s, 'to_fold_case') return case('fold', s) end

return unicode
