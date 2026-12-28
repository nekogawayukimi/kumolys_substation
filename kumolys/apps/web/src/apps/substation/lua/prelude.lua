-- Kumolys Substation : environnement des scripts Lua (format Automation 4).
--
-- Ce fichier est chargé avant chaque script, dans un état Lua 5.1 qui lui est propre. Il crée la
-- table `aegisub` (nom imposé par le format), l'objet des sous-titres passé aux macros, `include`,
-- les modules `aegisub.*`, `bit`, et retire ce qui sortirait du bac à sable (processus, fichiers
-- de la machine). Les fonctions venues de l'application arrivent dans `__host` ; elles sont
-- capturées ici puis retirées de l'environnement global.

-- Les tableaux JavaScript arrivent numérotés à partir de 0 : on les renumérote à partir de 1.
local function from_js(v, seen)
  if type(v) ~= 'table' then return v end
  seen = seen or {}
  if seen[v] then return v end
  seen[v] = true
  if rawget(v, 0) ~= nil then
    local n = 0
    while rawget(v, n) ~= nil do n = n + 1 end
    for i = n, 1, -1 do v[i] = v[i - 1] end
    v[0] = nil
  end
  for _, x in next, v do
    if type(x) == 'table' then from_js(x, seen) end
  end
  return v
end

local function wrap_js(f)
  return function(...) return from_js(f(...)) end
end

local host = {}
for k, f in next, __host do host[k] = wrap_js(f) end
__host = nil
local host_dialog = wrap_js(__host_dialog)
__host_dialog = nil
local host_includes = __includes
__includes = nil
do
  local impl = {}
  for k, f in next, __kumolys_impl do impl[k] = wrap_js(f) end
  package.loaded['aegisub.__impl'] = impl
  __kumolys_impl = nil
end

local type, pairs, ipairs, next, select, tostring, tonumber, error, setmetatable, getmetatable, rawget =
  type, pairs, ipairs, next, select, tostring, tonumber, error, setmetatable, getmetatable, rawget
local sformat, sgsub, sfind, ssub, slower = string.format, string.gsub, string.find, string.sub, string.lower
local tinsert, tremove, tsort, tconcat = table.insert, table.remove, table.sort, table.concat
local floor = math.floor
local newproxy = newproxy
_G.newproxy = nil

---------------------------------------------------------------------------------------------------
-- Bac à sable : rien qui lance un processus ou touche aux fichiers de la machine.
---------------------------------------------------------------------------------------------------
os.execute = nil
os.exit = nil
os.remove = nil
os.rename = nil
os.tmpname = nil
os.getenv = function() return nil end
io.popen = nil
package.loadlib = nil
package.cpath = ''
dofile = nil
loadfile = nil

-- Lua précompilé refusé : seul du texte source est chargé.
do
  local raw_loadstring, raw_load = loadstring, load
  local function is_binary(s) return type(s) == 'string' and s:byte(1) == 27 end
  function loadstring(s, name)
    if is_binary(s) then return nil, 'code Lua précompilé refusé' end
    return raw_loadstring(s, name)
  end
  function load(f, name)
    if type(f) ~= 'function' then return raw_load(f, name) end
    local parts = {}
    while true do
      local piece = f()
      if piece == nil or piece == '' then break end
      parts[#parts + 1] = piece
    end
    return loadstring(table.concat(parts), name or '=(load)')
  end
  string.dump = nil
end

---------------------------------------------------------------------------------------------------
-- pcall / xpcall qui laissent passer les attentes (boîtes de dialogue) : technique « coxpcall ».
-- En Lua 5.1, un pcall natif ne peut pas être suspendu ; les scripts qui affichent une boîte de
-- dialogue dans un pcall resteraient bloqués sans cela.
---------------------------------------------------------------------------------------------------
do
  local co_create, co_resume, co_yield, co_status = coroutine.create, coroutine.resume, coroutine.yield, coroutine.status
  local traceback = debug.traceback

  local function handle(handler, co, ok, ...)
    if not ok then
      return false, handler((...), co)
    end
    if co_status(co) == 'suspended' then
      return handle(handler, co, co_resume(co, co_yield(...)))
    end
    return true, ...
  end

  local function identity(e) return e end

  local function wrap(f)
    return function(...) return f(...) end
  end

  function xpcall(f, handler, ...)
    local co = co_create(wrap(f))
    local h = handler or identity
    return handle(function(e, c)
      if h == traceback then return traceback(c, tostring(e)) end
      return h(e)
    end, co, co_resume(co, ...))
  end

  local raw_pcall = pcall
  local getinfo = debug.getinfo
  local function is_c(f)
    if type(f) ~= 'function' then return false end
    local info = getinfo(f, 'S')
    return info and info.what == 'C'
  end

  function pcall(f, ...)
    -- Fonction C (error, string.format…) : rien à suspendre, pcall d'origine (mêmes messages).
    if is_c(f) then return raw_pcall(f, ...) end
    local co = co_create(wrap(f))
    return handle(identity, co, co_resume(co, ...))
  end
end

---------------------------------------------------------------------------------------------------
-- `debug` réduit à ce que les scripts utilisent pour leurs messages (traceback, getinfo sans la
-- fonction) : le reste donnerait accès aux objets internes de l'application (audit du 28/12/2026).
---------------------------------------------------------------------------------------------------
do
  local traceback, getinfo = debug.traceback, debug.getinfo
  debug = {
    traceback = traceback,
    getinfo = function(a, b, c)
      -- Un niveau de plus : cette fonction s'ajoute à la pile.
      if type(a) == 'number' then a = a + 1 end
      local info
      if c ~= nil then info = getinfo(a, b, c)
      elseif b ~= nil then info = getinfo(a, b)
      else info = getinfo(a) end
      if type(info) == 'table' then info.func = nil end
      return info
    end,
  }
  package.loaded.debug = debug
end

---------------------------------------------------------------------------------------------------
-- ipairs / pairs qui respectent __ipairs / __pairs (comme LuaJIT compilé avec la compat 5.2).
---------------------------------------------------------------------------------------------------
local special_ipairs = setmetatable({}, { __mode = 'k' })
do
  local raw_ipairs, raw_pairs = ipairs, pairs
  _G.ipairs = function(t)
    local special = special_ipairs[t]
    if special then return special(t) end
    local mt = getmetatable(t)
    if type(mt) == 'table' and mt.__ipairs then return mt.__ipairs(t) end
    return raw_ipairs(t)
  end
  _G.pairs = function(t)
    local mt = getmetatable(t)
    if type(mt) == 'table' and mt.__pairs then return mt.__pairs(t) end
    return raw_pairs(t)
  end
end

---------------------------------------------------------------------------------------------------
-- Motifs contenant l'octet nul : LuaJIT les accepte (`"\0"`), Lua 5.1 exige `%z`.
---------------------------------------------------------------------------------------------------
do
  local raw_find, raw_match, raw_gmatch, raw_gsub = string.find, string.match, string.gmatch, string.gsub
  local function fix(p)
    if type(p) == 'string' and raw_find(p, '\0', 1, true) then
      return (raw_gsub(p, '%z', '%%z'))
    end
    return p
  end
  string.find = function(s, p, init, plain)
    if plain then return raw_find(s, p, init, plain) end
    return raw_find(s, fix(p), init)
  end
  string.match = function(s, p, init) return raw_match(s, fix(p), init) end
  string.gmatch = function(s, p) return raw_gmatch(s, fix(p)) end
  string.gsub = function(s, p, r, n) return raw_gsub(s, fix(p), r, n) end
end

---------------------------------------------------------------------------------------------------
-- Ajouts LuaJIT courants : table.unpack, unpack, bit, math.pow…
---------------------------------------------------------------------------------------------------
table.unpack = table.unpack or unpack
if not math.pow then math.pow = function(a, b) return a ^ b end end

do
  -- Opérations binaires sur 32 bits, compatibles avec le module `bit` de LuaJIT.
  local function tobit(x)
    x = floor(tonumber(x) or 0) % 4294967296
    if x >= 2147483648 then x = x - 4294967296 end
    return x
  end
  local function u(x) return floor(tonumber(x) or 0) % 4294967296 end
  local function op(a, b, f)
    a, b = u(a), u(b)
    local r, p = 0, 1
    for _ = 1, 32 do
      local x, y = a % 2, b % 2
      if f(x, y) then r = r + p end
      a, b, p = (a - x) / 2, (b - y) / 2, p * 2
    end
    return tobit(r)
  end
  local function band2(a, b) return op(a, b, function(x, y) return x == 1 and y == 1 end) end
  local function bor2(a, b) return op(a, b, function(x, y) return x == 1 or y == 1 end) end
  local function bxor2(a, b) return op(a, b, function(x, y) return x ~= y end) end
  local function fold(f, a, ...)
    local r = a
    for i = 1, select('#', ...) do r = f(r, (select(i, ...))) end
    return tobit(r)
  end
  local bit = {
    tobit = tobit,
    bnot = function(a) return tobit(4294967295 - u(a)) end,
    band = function(...) return fold(band2, ...) end,
    bor = function(...) return fold(bor2, ...) end,
    bxor = function(...) return fold(bxor2, ...) end,
    lshift = function(a, n) return tobit(u(a) * 2 ^ (n % 32)) end,
    rshift = function(a, n) return tobit(floor(u(a) / 2 ^ (n % 32))) end,
    arshift = function(a, n)
      local x = tobit(a)
      return tobit(floor(x / 2 ^ (n % 32)))
    end,
    rol = function(a, n)
      n = n % 32
      a = u(a)
      return tobit((a * 2 ^ n) % 4294967296 + floor(a / 2 ^ (32 - n)))
    end,
    ror = function(a, n)
      n = n % 32
      a = u(a)
      return tobit(floor(a / 2 ^ n) + (a * 2 ^ (32 - n)) % 4294967296)
    end,
    bswap = function(a)
      a = u(a)
      local b0, b1, b2, b3 = a % 256, floor(a / 256) % 256, floor(a / 65536) % 256, floor(a / 16777216)
      return tobit(((b0 * 256 + b1) * 256 + b2) * 256 + b3)
    end,
    tohex = function(a, n)
      n = n or 8
      local up = n < 0
      if up then n = -n end
      local s = sformat(up and '%08X' or '%08x', u(a))
      return ssub(s, -n)
    end,
  }
  package.loaded.bit = bit
  package.loaded.bit32 = bit
  _G.bit = bit
end

---------------------------------------------------------------------------------------------------
-- Modules intégrés (`include` et `require`).
---------------------------------------------------------------------------------------------------
local include_cache = {}

local function load_builtin(name)
  local src = host_includes[name]
  if not src then return nil end
  local chunk, err = loadstring(src, '@' .. name)
  if not chunk then error(err, 0) end
  return chunk
end

-- `require 'aegisub.util'`, `require 'bit'`… : modules fournis par l'application.
tinsert(package.loaders, 2, function(name)
  local chunk = load_builtin(name .. '.lua') or load_builtin((sgsub(name, '%.', '/')) .. '.lua')
  if chunk then return chunk end
  return '\n\tno built-in module ' .. name
end)

-- `include("karaskel.lua")` : fichiers du dossier d'inclusion (fournis), puis dossier du script.
function include(name)
  if type(name) ~= 'string' then error('include: nom de fichier attendu', 2) end
  local chunk = load_builtin(name)
  if not chunk then
    local src = host.read_script_file(name)
    if not src then error(sformat("include: '%s' introuvable", name), 2) end
    local err
    chunk, err = loadstring(host.prepare_source(src), '@' .. name)
    if not chunk then error(err, 2) end
  end
  return chunk()
end

---------------------------------------------------------------------------------------------------
-- MoonScript : compilation en Lua avant chargement (compilateur MoonScript + LPeg en Lua pur).
---------------------------------------------------------------------------------------------------
function __kumolys_compile_moon(src, vendor)
  __kumolys_compile_moon = nil
  local function preload(name, file)
    local code = vendor[file]
    if code then
      package.preload[name] = function(...)
        local f, err = loadstring(code, '@' .. file)
        if not f then error(err, 0) end
        return f(...)
      end
    end
  end
  preload('lpeg', 'vendor/lulpeg.lua')
  for file in next, vendor do
    local mod = file:match('^vendor/(moonscript/.+)%.lua$')
    if mod then
      mod = mod:gsub('/', '.'):gsub('%.init$', '')
      preload(mod, file)
    end
  end
  local parse = require('moonscript.parse')
  local compile = require('moonscript.compile')
  local tree, err = parse.string(src)
  if not tree then error('MoonScript : ' .. tostring(err), 0) end
  local code, cerr, pos = compile.tree(tree)
  if not code then
    error('MoonScript : ' .. tostring(compile.format_error and compile.format_error(cerr, pos, src) or cerr), 0)
  end
  return code
end

---------------------------------------------------------------------------------------------------
-- Table `aegisub` (nom imposé par le format des scripts).
---------------------------------------------------------------------------------------------------
local CANCEL = setmetatable({}, { __tostring = function() return '__kumolys_cancel' end })
__kumolys_cancel = CANCEL

aegisub = {
  lua_automation_version = 4,
  __kumolys = true,
}

local registry = { macros = {}, filters = {} }
__kumolys_registry = registry

function aegisub.register_macro(name, description, processing, validation, is_active)
  if type(name) ~= 'string' then error('register_macro: le nom doit être une chaîne', 2) end
  if type(processing) ~= 'function' then error('register_macro: fonction de traitement attendue', 2) end
  tinsert(registry.macros, {
    name = name,
    description = tostring(description or ''),
    processing = processing,
    validation = validation,
    is_active = is_active,
  })
end

function aegisub.register_filter(name, description, priority, processing, config_dialog)
  if type(processing) ~= 'function' then error('register_filter: fonction de traitement attendue', 2) end
  tinsert(registry.filters, {
    name = tostring(name),
    description = tostring(description or ''),
    priority = tonumber(priority) or 0,
    processing = processing,
    config = config_dialog,
  })
end

local function format_log(...)
  local n = select('#', ...)
  if n == 0 then return '' end
  local fmt = ...
  if n == 1 then return tostring(fmt) end
  local ok, s = pcall(sformat, ...)
  if ok then return s end
  return tostring(fmt)
end

function aegisub.log(level, ...)
  if type(level) == 'number' then
    host.log(level, format_log(...))
  else
    host.log(-1, format_log(level, ...))
  end
end

aegisub.debug = { out = aegisub.log }

aegisub.progress = {
  set = function(p) host.progress_set(tonumber(p) or 0) end,
  task = function(...) host.progress_task(format_log(...)) end,
  title = function(...) host.progress_title(format_log(...)) end,
  is_cancelled = function() return host.is_cancelled() == true end,
}

function aegisub.cancel()
  error(CANCEL, 0)
end

local undo_points = {}
function aegisub.set_undo_point(description)
  tinsert(undo_points, tostring(description or ''))
end

function aegisub.gettext(s) return s end

-- Extension propre à Kumolys (absente des autres logiciels : à tester avant usage, ex.
-- `if aegisub.kumolys then … end`) : langue de l'interface et message bref à la fin du script.
aegisub.kumolys = {
  language = function() return host.language() or 'en' end,
  edition = function() return host.edition() or 'substation' end,
  notify = function(...) host.notify(format_log(...)) end,
  -- Majuscules Unicode complètes (é → É, ß → SS), comme l'éditeur.
  upper = function(s) return host.upper(tostring(s)) end,
}

function aegisub.decode_path(path)
  path = tostring(path)
  return (sgsub(path, '^%?(%a+)', function(kind) return host.decode_path(kind) or ('?' .. kind) end))
end

function aegisub.file_name() return host.file_name() end

local function nil_or(v) if v == nil or v == false then return nil end return v end

function aegisub.video_size()
  local v = host.video()
  if not v or not v.loaded then return nil end
  return v.width, v.height, v.ar, v.ar_type
end

function aegisub.frame_from_ms(ms)
  return nil_or(host.frame_from_ms(tonumber(ms) or 0))
end

function aegisub.ms_from_frame(frame)
  return nil_or(host.ms_from_frame(tonumber(frame) or 0))
end

function aegisub.keyframes()
  local k = host.keyframes()
  local out = {}
  if k then for i = 1, #k do out[i] = k[i] end end
  return out
end

function aegisub.get_audio_selection()
  local s = host.audio_selection()
  if not s then return nil end
  return s.start, s['end']
end

function aegisub.set_status_text(text) host.progress_task(tostring(text or '')) end

function aegisub.project_properties()
  local p = host.project_properties() or {}
  local out = {}
  for k, v in pairs(p) do out[k] = v end
  return out
end

function aegisub.text_extents(style, text)
  if type(style) ~= 'table' then error('text_extents: le style doit être une table', 2) end
  local r = host.text_extents({
    fontname = style.fontname, fontsize = style.fontsize, bold = style.bold, italic = style.italic,
    underline = style.underline, strikeout = style.strikeout, scale_x = style.scale_x,
    scale_y = style.scale_y, spacing = style.spacing,
  }, tostring(text or ''))
  return r[1], r[2], r[3], r[4]
end

-- Boîtes de dialogue : l'application les affiche et le script attend la réponse.
aegisub.dialog = {}

function aegisub.dialog.display(dialog, buttons, button_ids)
  if type(dialog) ~= 'table' then error('dialog.display: table de contrôles attendue', 2) end
  local controls = {}
  for i, c in ipairs(dialog) do
    local copy = {}
    for k, v in pairs(c) do
      if type(v) ~= 'function' then copy[k] = v end
    end
    controls[i] = copy
  end
  local btns = {}
  if type(buttons) == 'table' then for i, b in ipairs(buttons) do btns[i] = tostring(b) end end
  local ids = {}
  if type(button_ids) == 'table' then for k, v in pairs(button_ids) do ids[tostring(k)] = tostring(v) end end
  local r = host_dialog(controls, btns, ids)
  if r == nil or r.cancelled then
    local results = {}
    return false, results
  end
  local results = {}
  if r.values then
    for k, v in pairs(r.values) do results[k] = v end
  end
  local button = r.button
  if button == nil or button == '' then button = true end
  return button, results
end

function aegisub.dialog.open(title, default_file, default_dir, wildcards, allow_multiple, must_exist)
  host.log(2, "Ouvrir un fichier depuis un script n'est pas pris en charge.\n")
  return nil
end

function aegisub.dialog.save(title, default_file, default_dir, wildcards, dont_prompt_overwrite)
  host.log(2, "Enregistrer un fichier depuis un script n'est pas pris en charge.\n")
  return nil
end

---------------------------------------------------------------------------------------------------
-- Karaoké : découpe d'une ligne en syllabes (\k, \K, \kf, \ko).
---------------------------------------------------------------------------------------------------
function aegisub.parse_karaoke_data(line)
  if type(line) ~= 'table' or slower(tostring(line.class)) ~= 'dialogue' then
    error('Subtitle line must be a dialogue line', 2)
  end
  local result = { [0] = { duration = 0, start_time = 0, end_time = 0, tag = '', text = '', text_stripped = '' } }
  local text = tostring(line.text or '')
  local syls = {}
  local cur = nil
  local pos = 1
  local function new_syl(tag, dur)
    cur = { duration = dur, tag = tag, text = '', text_stripped = '' }
    tinsert(syls, cur)
  end
  while pos <= #text do
    local bs, be = sfind(text, '{[^}]*}', pos)
    local chunk = ssub(text, pos, (bs or (#text + 1)) - 1)
    if chunk ~= '' then
      if not cur then new_syl('\\k', 0) end
      cur.text = cur.text .. chunk
      cur.text_stripped = cur.text_stripped .. chunk
    end
    if not bs then break end
    local block = ssub(text, bs + 1, be - 1)
    local rest = {}
    local p = 1
    while p <= #block do
      local ks, ke, tag, dur = sfind(block, '\\(k[fo]?)(%d+%.?%d*)', p)
      if not ks then
        local KS, KE, D = sfind(block, '\\K(%d+%.?%d*)', p)
        if KS then ks, ke, tag, dur = KS, KE, 'K', D end
      end
      if not ks then
        tinsert(rest, ssub(block, p))
        break
      end
      tinsert(rest, ssub(block, p, ks - 1))
      if tag == 'K' then tag = 'kf' end
      new_syl('\\' .. tag, floor((tonumber(dur) or 0) * 10 + 0.5))
      p = ke + 1
    end
    local others = tconcat(rest)
    if others ~= '' then
      if not cur then new_syl('\\k', 0) end
      cur.text = cur.text .. '{' .. others .. '}'
    end
    pos = be + 1
  end
  local t = 0
  for i, s in ipairs(syls) do
    s.start_time = t
    s.end_time = t + s.duration
    t = s.end_time
    result[i] = s
  end
  return result
end

---------------------------------------------------------------------------------------------------
-- Objet des sous-titres (userdata : `#subs`, `subs[i]`, `subs.insert`…).
---------------------------------------------------------------------------------------------------
local VALID_CLASSES = { info = true, style = true, dialogue = true }

local function copy_entry(e)
  local c = {}
  for k, v in pairs(e) do
    if k == 'extra' and type(v) == 'table' then
      local x = {}
      for ek, ev in pairs(v) do x[ek] = ev end
      c[k] = x
    else
      c[k] = v
    end
  end
  return c
end

local function check_entry(e, level)
  if type(e) ~= 'table' then error("Can't convert a non-table value to AssEntry", level + 1) end
  local cls = e.class
  if type(cls) ~= 'string' then error("Table lacks 'class' field, can't convert to AssEntry", level + 1) end
  cls = slower(cls)
  if not VALID_CLASSES[cls] then error('Found line with unknown class: ' .. cls, level + 1) end
  local c = copy_entry(e)
  c.class = cls
  if cls == 'dialogue' then
    c.start_time = floor(tonumber(c.start_time) or 0)
    c.end_time = floor(tonumber(c.end_time) or 0)
    c.layer = floor(tonumber(c.layer) or 0)
    c.margin_l = floor(tonumber(c.margin_l) or 0)
    c.margin_r = floor(tonumber(c.margin_r) or 0)
    c.margin_t = floor(tonumber(c.margin_t) or 0)
    c.margin_b = c.margin_t
    c.comment = c.comment and true or false
    c.style = tostring(c.style or 'Default')
    c.actor = tostring(c.actor or '')
    c.effect = tostring(c.effect or '')
    c.text = tostring(c.text or '')
  end
  return c
end

-- Provenance des copies lues : une ligne lue puis réécrite ailleurs (tri, déplacement) garde son
-- identité dans l'éditeur (historique, co-édition) au lieu de devenir une nouvelle ligne.
local origin = setmetatable({}, { __mode = 'k' })

local function read_entry(lines, ids, i)
  local c = copy_entry(lines[i])
  if ids[i] then origin[c] = ids[i] end
  return c
end

-- Identité d'une ligne écrite : la sienne si elle vient d'une lecture, marquée comme reprise
-- (`{ id }`) quand elle arrive à une autre place, pour départager les doublons à la fin.
local function written_id(v, current)
  local from = origin[v]
  if type(from) == 'table' then from = from.id end
  if from == nil then return false end
  if from == current then return current end
  return { id = from }
end

--- Identités finales : une identité reprise n'est gardée que si elle n'est pas déjà prise.
local function resolve_ids(ids, n)
  local used, out = {}, {}
  for i = 1, n do
    local v = ids[i]
    if type(v) == 'string' then used[v] = true end
  end
  for i = 1, n do
    local v = ids[i]
    if type(v) == 'table' then
      if used[v.id] then
        out[i] = false
      else
        used[v.id] = true
        out[i] = v.id
      end
    else
      out[i] = v or false
    end
  end
  return out
end

local function make_subtitles(doc, read_only)
  local lines, ids = doc.lines, doc.ids
  local n = doc.n
  local proxy = newproxy(true)
  local mt = getmetatable(proxy)

  local function bounds(i, level)
    if type(i) ~= 'number' or i < 1 or i > n or i ~= floor(i) then
      error(sformat('Requested out-of-range line from subtitle file: %s', tostring(i)), level + 1)
    end
  end
  local function check_modify(level)
    if read_only then error('Attempt to modify subtitles in read-only feature context.', level + 1) end
    doc.modified = true
  end

  local function do_delete(...)
    check_modify(2)
    local list = {}
    local argc = select('#', ...)
    if argc == 1 and type((...)) == 'table' then
      for _, v in pairs((...)) do tinsert(list, v) end
    else
      for i = 1, argc do tinsert(list, (select(i, ...))) end
    end
    local del = {}
    for _, v in ipairs(list) do
      v = tonumber(v)
      if not v or v < 1 or v > n then error('Out of range line index', 2) end
      del[floor(v)] = true
    end
    local out = 0
    local nl, ni = {}, {}
    for i = 1, n do
      if not del[i] then
        out = out + 1
        nl[out], ni[out] = lines[i], ids[i]
      end
    end
    lines, ids, n = nl, ni, out
    doc.lines, doc.ids, doc.n = nl, ni, out
  end

  local function do_deleterange(a, b)
    check_modify(2)
    a = math.max(floor(tonumber(a) or 1), 1)
    b = math.min(floor(tonumber(b) or 0), n)
    if a > b then return end
    local d = {}
    for i = a, b do tinsert(d, i) end
    do_delete(d)
  end

  local function do_append(...)
    check_modify(2)
    for i = 1, select('#', ...) do
      local e = check_entry((select(i, ...)), 2)
      -- Comme l'original : après la dernière ligne de la même classe, sinon à la fin.
      local at = n + 1
      for j = n, 1, -1 do
        if lines[j].class == e.class then at = j + 1 break end
      end
      tinsert(lines, at, e)
      tinsert(ids, at, written_id((select(i, ...)), nil))
      n = n + 1
      doc.n = n
    end
  end

  local function do_insert(before, ...)
    check_modify(2)
    before = tonumber(before)
    if not before or before < 1 or before > n + 1 then error('Out of range line index', 2) end
    before = floor(before)
    if before == n + 1 then return do_append(...) end
    for i = 1, select('#', ...) do
      local e = check_entry((select(i, ...)), 2)
      tinsert(lines, before + i - 1, e)
      tinsert(ids, before + i - 1, written_id((select(i, ...)), nil))
      n = n + 1
      doc.n = n
    end
  end

  local function strip_self(f)
    return function(first, ...)
      if first == proxy then return f(...) end
      return f(first, ...)
    end
  end

  local methods = {
    delete = strip_self(do_delete),
    deleterange = strip_self(do_deleterange),
    insert = strip_self(do_insert),
    append = strip_self(do_append),
    script_resolution = function()
      local x, y
      for i = 1, n do
        local l = lines[i]
        if l.class == 'info' then
          if l.key == 'PlayResX' then x = tonumber(l.value) end
          if l.key == 'PlayResY' then y = tonumber(l.value) end
        end
      end
      return x or 384, y or 288
    end,
  }

  mt.__index = function(_, k)
    if type(k) == 'number' then
      bounds(k, 2)
      return read_entry(lines, ids, k)
    end
    if k == 'n' then return n end
    local m = methods[k]
    if m then return m end
    error(sformat("Invalid indexing in Subtitle File object: '%s'", tostring(k)), 2)
  end

  mt.__newindex = function(_, k, v)
    local i = tonumber(k)
    if not i then error('Attempt to index a Subtitle File object with a non-number', 2) end
    i = floor(i)
    if i < 0 then
      do_insert(-i, v)
    elseif i == 0 then
      do_append(v)
    elseif v == nil then
      do_delete(i)
    else
      check_modify(2)
      bounds(i, 2)
      lines[i] = check_entry(v, 2)
      local current = ids[i]
      if type(current) == 'table' then current = nil end
      local id = written_id(v, current)
      -- Ligne sans provenance écrite par-dessus : elle remplace celle de cette place.
      if id ~= false then ids[i] = id end
    end
  end

  mt.__len = function() return n end
  mt.__ipairs = function()
    return function(_, i)
      i = i + 1
      if i > n then return nil end
      return i, read_entry(lines, ids, i)
    end, proxy, 0
  end
  special_ipairs[proxy] = mt.__ipairs
  mt.__tostring = function() return 'subtitles' end
  mt.__metatable = false

  return proxy
end

---------------------------------------------------------------------------------------------------
-- Points d'entrée appelés par l'application.
---------------------------------------------------------------------------------------------------
local function to_list(t)
  local out = {}
  if type(t) == 'table' then
    for _, v in ipairs(t) do
      local x = tonumber(v)
      if x then tinsert(out, floor(x)) end
    end
  end
  return out
end

local function find_feature(kind, index)
  local list = kind == 'filter' and registry.filters or registry.macros
  local f = list[index]
  if not f then error('Fonction de script introuvable', 0) end
  return f
end

-- Lance la validation d'une macro (lecture seule). Renvoie true/false (+ description).
function __kumolys_validate(index, doc, sel, active)
  from_js(doc) from_js(sel)
  local m = find_feature('macro', index)
  if not m.validation then return true end
  local subs = make_subtitles(doc, true)
  local ok, desc = m.validation(subs, to_list(sel), active)
  return ok and true or false, desc
end

function __kumolys_is_active(index, doc, sel, active)
  from_js(doc) from_js(sel)
  local m = find_feature('macro', index)
  if not m.is_active then return false end
  local subs = make_subtitles(doc, true)
  return m.is_active(subs, to_list(sel), active) and true or false
end

-- Lance une macro ou un filtre ; renvoie l'état du document après exécution.
function __kumolys_run(kind, index, doc, sel, active, settings)
  from_js(doc) from_js(sel) from_js(settings)
  local f = find_feature(kind, index)
  undo_points = {}
  doc.modified = false
  local subs = make_subtitles(doc, false)
  local out = { cancelled = false }
  local new_sel, new_active
  if kind == 'filter' then
    f.processing(subs, settings or {})
  else
    new_sel, new_active = f.processing(subs, to_list(sel), active)
  end
  if type(new_sel) == 'table' then out.sel = to_list(new_sel) end
  if type(new_active) == 'number' then out.active = floor(new_active) end
  out.modified = doc.modified
  out.n = doc.n
  out.lines = doc.lines
  out.ids = resolve_ids(doc.ids, doc.n)
  out.undo = undo_points
  return out
end
