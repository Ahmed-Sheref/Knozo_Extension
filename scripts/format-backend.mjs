import assert from "node:assert/strict";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "acorn";
import beautify from "js-beautify";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const options = JSON.parse(await readFile(join(root, ".jsbeautifyrc"), "utf8"));
const checkOnly = process.argv.includes("--check");
const directories = [
    "ai", "auth", "config", "Controllers", "integrations", "jobs", "mail",
    "middleware", "Models", "Routes", "services", "utils", "validators"
];

async function javascriptFiles(directory)
{
    const files = [];

    for (const entry of await readdir(directory, { withFileTypes: true }))
    {
        const path = join(directory, entry.name);

        if (entry.isDirectory())
        {
            files.push(...await javascriptFiles(path));
        }
        else if (entry.name.endsWith(".js"))
        {
            files.push(path);
        }
    }

    return files;
}

function visit(node, callback)
{
    if (!node || typeof node !== "object")
    {
        return;
    }

    if (node.type)
    {
        callback(node);
    }

    for (const value of Object.values(node))
    {
        if (Array.isArray(value))
        {
            for (const child of value)
            {
                visit(child, callback);
            }
        }
        else if (value && typeof value === "object")
        {
            visit(value, callback);
        }
    }
}

function parseSource(source)
{
    return parse(source, { ecmaVersion: "latest", sourceType: "module" });
}

// Ignore layout and the two intentional readability changes when comparing ASTs:
// braces around a control-flow body, and an explicit return in an arrow function.
function comparableTree(tree)
{
    visit(tree, node =>
    {
        delete node.start;
        delete node.end;
        delete node.raw;

        if (node.type === "ArrowFunctionExpression" && node.body.type === "BlockStatement" &&
            node.body.body.length === 1 && node.body.body[0].type === "ReturnStatement" &&
            node.body.body[0].argument)
        {
            node.body = node.body.body[0].argument;
            node.expression = true;
        }

        const fields = [];

        if (node.type === "IfStatement")
        {
            fields.push("consequent", "alternate");
        }
        else if (["ForStatement", "ForInStatement", "ForOfStatement", "WhileStatement", "DoWhileStatement"].includes(node.type))
        {
            fields.push("body");
        }

        for (const field of fields)
        {
            const body = node[field];

            if (body?.type === "BlockStatement" && body.body.length === 1)
            {
                node[field] = body.body[0];
            }
        }
    });

    return tree;
}

function readableStructure(source)
{
    const tree = parseSource(source);
    const insertions = new Map();

    function insert(position, text)
    {
        insertions.set(position, (insertions.get(position) || "") + text);
    }

    function wrapBody(body)
    {
        if (body && body.type !== "BlockStatement")
        {
            insert(body.start, "{\n");
            insert(body.end, "\n}");
        }
    }

    function breakBefore(position)
    {
        const lineStart = source.lastIndexOf("\n", position - 1) + 1;

        if (source.slice(lineStart, position).trim())
        {
            insert(position, "\n");
        }
    }

    visit(tree, node =>
    {
        if (node.type === "IfStatement")
        {
            wrapBody(node.consequent);

            if (node.alternate?.type !== "IfStatement")
            {
                wrapBody(node.alternate);
            }
        }
        else if (["ForStatement", "ForInStatement", "ForOfStatement", "WhileStatement", "DoWhileStatement"].includes(node.type))
        {
            wrapBody(node.body);
        }

        if (node.type === "CallExpression" && node.arguments.length > 1 &&
            source.slice(node.start, node.end).replace(/\s+/g, " ").length > 120 &&
            node.arguments.some(argument => argument.type === "ObjectExpression"))
        {
            for (const argument of node.arguments)
            {
                breakBefore(argument.start);

                if (argument.type === "ObjectExpression" && argument.properties.length)
                {
                    for (const property of argument.properties)
                    {
                        breakBefore(property.start);
                    }

                    breakBefore(argument.end - 1);
                }
            }
        }

        if (["IfStatement", "WhileStatement"].includes(node.type) &&
            source.slice(node.test.start, node.test.end).length > 120)
        {
            visit(node.test, expression =>
            {
                if (expression.type === "LogicalExpression")
                {
                    breakBefore(expression.right.start);
                }
            });
        }

        if (node.type === "BlockStatement" && node.body.length &&
            !source.slice(node.start, node.end).includes("\n"))
        {
            insert(node.start + 1, "\n");
            insert(node.end - 1, "\n");
        }

        if (["ObjectExpression", "ObjectPattern"].includes(node.type) && node.properties.length &&
            (node.type === "ObjectExpression" && node.properties.length > 3 ||
                source.slice(node.start, node.end).replace(/\s+/g, " ").length > 100))
        {
            breakBefore(node.start);
            for (const property of node.properties)
            {
                breakBefore(property.start);
            }

            breakBefore(node.end - 1);
        }
    });

    for (const [position, text] of [...insertions].sort((left, right) => right[0] - left[0]))
    {
        source = source.slice(0, position) + text + source.slice(position);
    }

    return source;
}

function compactShortValues(source)
{
    const tokens = [];
    const tree = parse(source, { ecmaVersion: "latest", sourceType: "module", onToken: tokens });
    const gaps = new Map();

    function compact(start, end)
    {
        for (let index = 1; index < tokens.length; index++)
        {
            const previous = tokens[index - 1];
            const current = tokens[index];

            if (previous.start >= start && current.end <= end &&
                /^\s+$/.test(source.slice(previous.end, current.start)))
            {
                gaps.set(previous.end, { end: current.start, text: " " });
            }
        }
    }

    visit(tree, node =>
    {
        if ((node.type === "ObjectPattern" || node.type === "ArrayExpression" ||
                node.type === "ObjectExpression" && node.properties.length <= 3) &&
            source.slice(node.start, node.end).replace(/\s+/g, " ").length <= 100)
        {
            compact(node.start, node.end);
        }

        if (node.type === "MemberExpression" && !node.computed)
        {
            const gap = source.slice(node.object.end, node.property.start);

            if (/^[\s?.]+$/.test(gap))
            {
                gaps.set(node.object.end, { end: node.property.start, text: gap.replace(/\s/g, "") });
            }
        }

        // Keep member names and comparison operands together when wrapping conditions.
        if (node.type === "IfStatement" || node.type === "WhileStatement")
        {
            compact(node.test.start, node.test.end);
        }

        if (node.type === "VariableDeclaration")
        {
            const first = node.declarations[0];

            if (/^\s+$/.test(source.slice(node.start + node.kind.length, first.start)))
            {
                gaps.set(node.start + node.kind.length, { end: first.start, text: " " });
            }
        }
    });

    for (const [position, replacement] of [...gaps].sort((left, right) => right[0] - left[0]))
    {
        source = source.slice(0, position) + replacement.text + source.slice(replacement.end);
    }

    return source;
}

function explicitObjectReturns(source)
{
    const replacements = [];

    visit(parseSource(source), node =>
    {
        if (node.type !== "ArrowFunctionExpression" || node.body.type !== "ObjectExpression")
        {
            return;
        }

        const arrowEnd = source.lastIndexOf("=>", node.body.start) + 2;
        const prefix = source.slice(arrowEnd, node.body.start);
        const suffix = source.slice(node.body.end, node.end);

        if (/^[\s(]*$/.test(prefix) && /^[\s)]*$/.test(suffix))
        {
            replacements.push({ start: arrowEnd, end: node.body.start, text: "\n{\nreturn " });
            replacements.push({ start: node.body.end, end: node.end, text: ";\n}" });
        }
    });

    for (const replacement of replacements.sort((left, right) => right.start - left.start))
    {
        source = source.slice(0, replacement.start) + replacement.text + source.slice(replacement.end);
    }

    return source;
}

function compactImports(source)
{
    const imports = parseSource(source).body.filter(node => node.type === "ImportDeclaration");

    for (const declaration of imports.reverse())
    {
        const text = source.slice(declaration.start, declaration.end);

        // Leave comments and quoted module specifiers untouched.
        if (text.includes("//") || text.includes("/*"))
        {
            continue;
        }

        const prefix = source.slice(declaration.start, declaration.source.start)
            .replace(/\s+/g, " ").replace(/\{\s*/g, "{ ").replace(/\s*\}/g, " }");
        source = source.slice(0, declaration.start) + prefix +
            source.slice(declaration.source.start);
    }

    return source;
}

function separateSections(source)
{
    const comments = [];
    const tree = parse(source, { ecmaVersion: "latest", sourceType: "module", onComment: comments });
    const positions = new Set();

    function separate(node, previous)
    {
        const leadingComment = comments.find(comment => comment.start >= previous.end && comment.end <= node.start);
        const start = leadingComment?.start ?? node.start;
        const lineStart = source.lastIndexOf("\n", start - 1) + 1;

        if (/^\s*$/.test(source.slice(lineStart, start)))
        {
            positions.add(lineStart);
        }
    }

    function statementGroup(node)
    {
        if (node.type === "VariableDeclaration" && node.declarations.some(declaration =>
            ["ArrowFunctionExpression", "FunctionExpression"].includes(declaration.init?.type)))
        {
            return "function";
        }

        return node.type;
    }

    visit(tree, node =>
    {
        if (node.type !== "Program" && node.type !== "BlockStatement")
        {
            return;
        }

        for (let index = 1; index < node.body.length; index++)
        {
            const previous = node.body[index - 1];
            const current = node.body[index];

            if (node.type === "Program" && current.type !== "ImportDeclaration" ||
                statementGroup(previous) !== statementGroup(current) || statementGroup(current) === "function")
            {
                separate(current, previous);
            }
        }
    });

    for (const position of [...positions].sort((left, right) => right - left))
    {
        source = source.slice(0, position) + "\n" + source.slice(position);
    }

    return source;
}

const files = ["Server.js", "index.js", "api-docs.js"].map(file => join(root, file));

for (const directory of directories)
{
    files.push(...await javascriptFiles(join(root, directory)));
}

let changed = 0;

function formatSource(source)
{
    for (let attempt = 0; attempt < 5; attempt++)
    {
        const structured = readableStructure(compactShortValues(explicitObjectReturns(source)));
        const formatted = separateSections(compactImports(beautify.js(structured, options)));

        if (formatted === source)
        {
            return formatted;
        }

        source = formatted;
    }

    throw new Error("Backend formatting did not stabilize after five passes.");
}

for (const file of files.sort())
{
    const original = await readFile(file, "utf8");
    const formatted = formatSource(original);

    assert.deepStrictEqual(comparableTree(parseSource(formatted)), comparableTree(parseSource(original)),
        `Formatting changed program structure: ${relative(root, file)}`);

    if (formatted !== original.replaceAll("\r\n", "\n"))
    {
        changed++;

        if (checkOnly)
        {
            console.log(relative(root, file));
        }
        else
        {
            await writeFile(file, formatted);
        }
    }
}

console.log(`${files.length} backend files checked; ${changed} ${checkOnly ? "need formatting" : "formatted"}.`);

if (checkOnly && changed)
{
    process.exitCode = 1;
}
