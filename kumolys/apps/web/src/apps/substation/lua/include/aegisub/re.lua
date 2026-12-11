-- Copyright (c) 2012, Thomas Goyne <plorkyeran@aegisub.org>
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
-- Kumolys : réécriture en Lua 5.1 du module `aegisub.re` (à l'origine en MoonScript sur
-- boost::regex). Les expressions sont exécutées par le moteur d'expressions régulières de
-- l'application (module interne `aegisub.__impl`), avec les réglages par défaut de boost :
-- `^`/`$` en début/fin de ligne et `.` qui reconnaît aussi le saut de ligne.

local impl = require 'aegisub.__impl'
local error, next, select, type, setmetatable, tostring = error, next, select, type, setmetatable, tostring

local FLAG = {}
local function flag(name, value) return setmetatable({ name = name, value = value }, FLAG) end
local function is_flag(v) return type(v) == 'table' and getmetatable(v) == FLAG end

local FLAGS = {
  ICASE = 1, NOSUB = 2, COLLATE = 4, NEWLINE_ALT = 8, NO_MOD_M = 16, NO_MOD_S = 32,
  MOD_X = 64, NO_EMPTY_SUBEXPRESSIONS = 128,
}

local function process_flags(...)
  local flags = 0
  for i = 1, select('#', ...) do
    local v = select(i, ...)
    if not is_flag(v) then error('Flags must follow all non-flag arguments', 3) end
    flags = bit.bor(flags, v.value)
  end
  return flags
end

local function select_first(n, a, ...)
  if n == 0 then return end
  return a, select_first(n - 1, ...)
end

local function unpack_args(...)
  local flags_start
  for i = 1, select('#', ...) do
    if is_flag((select(i, ...))) then flags_start = i break end
  end
  if not flags_start then return 0, ... end
  return process_flags(select(flags_start, ...)), select_first(flags_start - 1, ...)
end

local RegEx = {}
RegEx.__index = RegEx

local function check_self(self)
  if getmetatable(self) ~= RegEx then
    error('re method called with invalid self. You probably used . when : is needed.', 3)
  end
end

local function search(self, str, start)
  if start > #str then return end
  local r = impl.re_search(self._pattern, self._flags, str, start)
  if r then return r[1], r[2] end
end

-- Renvoie {{first, last}, …} (positions absolues, 1 = premier octet), ou nil.
local function raw_match(self, str, start)
  return impl.re_match(self._pattern, self._flags, str, start)
end

function RegEx:gsplit(str, skip_empty, max_split)
  check_self(self)
  if not max_split or max_split <= 0 then max_split = #str end
  local start, prev = 0, 1
  local do_split
  do_split = function()
    if not str or #str == 0 then return end
    local first, last
    if max_split > 0 then first, last = search(self, str, start) end
    if not first or first > #str then
      local ret = str:sub(prev, #str)
      str = nil
      if skip_empty and #ret == 0 then return nil end
      return ret
    end
    local ret = str:sub(prev, first - 1)
    prev = last + 1
    if start >= last then start = start + 1 else start = last end
    if skip_empty and #ret == 0 then return do_split() end
    max_split = max_split - 1
    return ret
  end
  return do_split
end

function RegEx:split(str, skip_empty, max_split)
  local out = {}
  for v in self:gsplit(str, skip_empty, max_split) do out[#out + 1] = v end
  return out
end

function RegEx:gfind(str)
  check_self(self)
  local start = 0
  return function()
    local first, last = search(self, str, start)
    if not first then return end
    if last > start then start = last else start = start + 1 end
    return str:sub(first, last), first, last
  end
end

function RegEx:find(str)
  local ret = {}
  for s, f, l in self:gfind(str) do ret[#ret + 1] = { str = s, first = f, last = l } end
  return next(ret) and ret or nil
end

function RegEx:gmatch(str, start)
  check_self(self)
  start = start and (start - 1) or 0
  local m = raw_match(self, str, start)
  local i = 0
  return function()
    if not m then return end
    i = i + 1
    local g = m[i]
    if not g then return end
    return { str = str:sub(g[1], g[2]), first = g[1], last = g[2] }
  end
end

function RegEx:match(str, start)
  local ret = {}
  for v in self:gmatch(str, start) do ret[#ret + 1] = v end
  if next(ret) == nil then return nil end
  return ret
end

local function replace_match(match, func, str, last, acc)
  if last < match.last then acc[#acc + 1] = str:sub(last, match.first - 1) end
  local repl = func(match.str, match.first, match.last)
  if type(repl) == 'string' then acc[#acc + 1] = repl else acc[#acc + 1] = match.str end
  return match.first, match.last + 1
end

local function do_single_replace_fun(self, func, str, acc, pos)
  local matches = self:match(str, pos)
  if not matches then return pos end
  local start = (#matches == 1) and 1 or 2
  local last = pos
  local first
  for i = start, #matches do
    first, last = replace_match(matches[i], func, str, last, acc)
  end
  if first == last then
    acc[#acc + 1] = str:sub(last, last)
    last = last + 1
  end
  return last, matches[1].first <= #str
end

local function do_replace_fun(self, func, str, max)
  local acc = {}
  local pos = 1
  for _ = 1, max do
    local more
    pos, more = do_single_replace_fun(self, func, str, acc, pos)
    if not more then break end
  end
  return table.concat(acc, '') .. str:sub(pos)
end

function RegEx:sub(str, repl, max_count)
  check_self(self)
  if not max_count or max_count == 0 then max_count = #str + 1 end
  if type(repl) == 'function' then
    return do_replace_fun(self, repl, str, max_count)
  elseif type(repl) == 'string' then
    return impl.re_replace(self._pattern, self._flags, repl, str, max_count)
  end
  error('re.sub: replacement must be a string or a function', 2)
end

local function real_compile(pattern, level, flags)
  if type(pattern) ~= 'string' then error('Regular expression must be a string', level + 1) end
  if pattern == '' then error('Regular expression must not be empty', level + 1) end
  local err = impl.re_compile(pattern, flags)
  if err then error(err, level + 1) end
  return setmetatable({ _pattern = pattern, _flags = flags }, RegEx)
end

local function gen_wrapper(name)
  return function(str, pattern, ...)
    if type(str) ~= 'string' then error("bad argument #1 (string expected, got " .. type(str) .. ")", 2) end
    local compiled = real_compile(pattern, 3, (unpack_args(...)))
    return compiled[name](compiled, str, select(2, unpack_args(...)))
  end
end

local re = {
  compile = function(pattern, ...) return real_compile(pattern, 2, process_flags(...)) end,
  split = gen_wrapper('split'),
  gsplit = gen_wrapper('gsplit'),
  find = gen_wrapper('find'),
  gfind = gen_wrapper('gfind'),
  match = gen_wrapper('match'),
  gmatch = gen_wrapper('gmatch'),
  sub = gen_wrapper('sub'),
}
for name, value in pairs(FLAGS) do re[name] = flag(name, value) end

return re
