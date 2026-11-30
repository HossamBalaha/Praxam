-- TaskList.lua — runs through `lua` (the runtime registry's Lua entry).
-- Convention: camelCase variables, PascalCase functions.

-- Render one task row.
local function RenderTask(index, task)
    return string.format("[%d] %s (%s)", index, task.title, task.status)
end

-- The demo entry point.
local tasks = {
    {title = "Add .diff support", status = "done"},
    {title = "Audit every language", status = "done"},
    {title = "Ship v0.2.0", status = "next"},
}
for index, task in ipairs(tasks) do
    print(RenderTask(index, task))
end
