-- Block marks for Prism Studio's live design canvas (marks.js). Runs only when a build is asked for a canvas: first in the
-- filter chain, then again last.
--   First pass: lines the document's top-level blocks up with the format file's blocks (PRISM_MARKS, a JSON list from
--   marks.js: each block's id and Markdown, and a fenced div's inner blocks as items), by reading each block on its own
--   and matching what it parses to. A fenced div gets data-pb (or data-pi for an item) as an attribute, because the kit's
--   own filters look at divs by class; anything else is wrapped in a div of class prism-pb (or prism-pi).
--   Last pass: each wrapper becomes its content between two HTML comments (<!--pb:b03--> ... <!--/pb:b03-->), which no
--   stylesheet or selector can see, so the page lays out exactly as it does without marks.
local file = os.getenv("PRISM_MARKS")
if not file or file == "" then return {} end

local function read_json(f)
  local h = io.open(f, "r")
  if not h then return nil end
  local ok, t = pcall(pandoc.json.decode, h:read("a"), false)
  h:close()
  return ok and t or nil
end

local parsed_cache = {}
local function parse(md)
  if parsed_cache[md] then return parsed_cache[md] end
  local ok, d = pcall(pandoc.read, md, "markdown")
  local out = ok and d.blocks or pandoc.List({})
  parsed_cache[md] = out
  return out
end

local text = pandoc.utils.stringify
local function same(a, b) return a.t == b.t end

-- Tags the block at slot s (a list and a position in it) with an id: an attribute on a div, a wrapper around anything else.
-- A block two chunks share (a loose list pandoc reads as one) carries both ids, joined with a comma.
local function mark(s, kind, id)
  local b = s.list[s.i]
  local attr = kind == "pb" and "data-pb" or "data-pi"
  if b.t == "Div" and (b.classes:includes("prism-" .. kind) or not (b.classes:includes("prism-pb") or b.classes:includes("prism-pi"))) then
    local was = b.attributes[attr]
    b.attributes[attr] = was and (was .. "," .. id) or id
  else
    s.list[s.i] = pandoc.Div({ b }, pandoc.Attr("", { "prism-" .. kind }, { [attr] = id }))
  end
end
local function block(s)
  local b = s.list[s.i]
  if b.t == "Div" and (b.classes:includes("prism-pb") or b.classes:includes("prism-pi")) then return b.content[1] end
  return b
end

-- Lines the slots up with the chunks they came from, marking each.
local function align(slots, chunks, kind)
  local p = 1
  for _, c in ipairs(chunks) do
    -- Notes and captions are items of no one (a JSON null, which decodes to userdata): they are lined up but not marked.
    local id = type(c.id) == "string" and c.id or nil
    for _, want in ipairs(parse(c.md)) do
      if slots[p] and same(block(slots[p]), want) then
        if id then mark(slots[p], kind, id) end
        p = p + 1
      elseif p > 1 and block(slots[p - 1]).t == want.t and text(block(slots[p - 1])):find(text(want), 1, true) then
        -- Two chunks pandoc reads as one block (a loose list): the block carries both ids.
        if id then mark(slots[p - 1], kind, id) end
      else
        -- Something the file's blocks don't account for: look a few blocks ahead for this one before giving up on it.
        for k = p + 1, math.min(p + 3, #slots) do
          if same(block(slots[k]), want) and text(block(slots[k])) == text(want) then
            if id then mark(slots[k], kind, id) end
            p = k + 1
            break
          end
        end
      end
    end
  end
end

local function slots_of(list, expand)
  local out = {}
  for i, b in ipairs(list) do
    if expand and b.t == "Div" and b.classes:includes("carousel") then
      for j = 1, #b.content do out[#out + 1] = { list = b.content, i = j } end
    else out[#out + 1] = { list = list, i = i } end
  end
  return out
end

local function has_id(div, id)
  for x in (div.attributes["data-pb"] or ""):gmatch("[^,]+") do if x == id then return true end end
  return false
end

local function first_pass(doc)
  local spec = read_json(file)
  if not spec then return nil end
  local chunks = spec.blocks or {}
  -- A carousel's panels are the board's blocks: they line up inside its outer fence, with whatever sits around it.
  local slots = slots_of(doc.blocks, spec.carousel)
  align(slots, chunks, "pb")
  -- Items: a fenced div's inner blocks, lined up inside the div.
  for _, c in ipairs(chunks) do
    if c.items and #c.items > 0 then
      for _, s in ipairs(slots) do
        local div = s.list[s.i]
        if div.t == "Div" and has_id(div, c.id) then align(slots_of(div.content, false), c.items, "pi") end
      end
    end
  end
  doc.meta["prism-marked"] = true
  return doc
end

-- Wrappers out, comments in.
local function unwrap(blocks)
  local out = pandoc.List({})
  for _, b in ipairs(blocks) do
    if b.t == "Div" and (b.classes:includes("prism-pb") or b.classes:includes("prism-pi")) then
      local kind = b.classes:includes("prism-pb") and "pb" or "pi"
      local id = b.attributes["data-" .. kind]
      out:insert(pandoc.RawBlock("html", "<!--" .. kind .. ":" .. id .. "-->"))
      out:extend(unwrap(b.content))
      out:insert(pandoc.RawBlock("html", "<!--/" .. kind .. ":" .. id .. "-->"))
    else
      out:insert(b)
    end
  end
  return out
end

local function last_pass(doc)
  doc.meta["prism-marked"] = nil
  doc = doc:walk({ Div = function(d) d.content = unwrap(d.content); return d end })
  doc.blocks = unwrap(doc.blocks)
  return doc
end

return {
  { Pandoc = function(doc) if doc.meta["prism-marked"] then return last_pass(doc) end return first_pass(doc) end },
}
