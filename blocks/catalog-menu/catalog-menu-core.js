const LINE_PATTERN = /^commerce\s*:\s*(.+)$/i;
const ALL = 'all';

const CATEGORIES_QUERY = `query CatalogMenuCategories($roles: [String!]) {
  categories(roles: $roles) { id name level parentId position urlPath children }
}`;
const MENU_ROLES = ['show_in_menu'];

const FILTER_BY_VISIBLE_PRODUCTS = true;
const VISIBILITY_FILTER = '{attribute: "visibility", in: ["Search", "Catalog, Search"]}';

function normalise(text) {
  return (text || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function ownText(li) {
  return [...li.childNodes]
    .filter((node) => !(node.nodeType === 1 && node.tagName === 'UL'))
    .map((node) => node.textContent)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function findMenuLines(root) {
  return [...root.querySelectorAll('li')]
    .map((li) => ({ li, match: ownText(li).match(LINE_PATTERN) }))
    .filter(({ match }) => match)
    .map(({ li, match }) => {
      const name = match[1].trim();
      return { li, name: name.toLowerCase() === ALL ? null : name };
    });
}

function pathKey(urlPath) {
  return normalise(urlPath).replace(/^\/+|\/+$/g, '');
}

function pagePath(cell) {
  const link = cell.querySelector('a[href]');
  const text = (link ? link.getAttribute('href') : cell.textContent).trim();
  if (!text) return null;
  if (/^https?:\/\//i.test(text)) {
    try {
      const url = new URL(text);
      return `${url.pathname}${url.search}`;
    } catch {
      return null;
    }
  }
  return text.startsWith('/') ? text : `/${text}`;
}

export function readPageLinks(block) {
  const links = new Map();
  [...block.children].forEach((row) => {
    const [category, page] = row.children;
    const key = category ? pathKey(category.textContent) : '';
    const path = page ? pagePath(page) : null;
    if (key && path && !links.has(key)) links.set(key, path);
  });
  return links;
}

function byPosition(a, b) {
  return (a.position ?? 0) - (b.position ?? 0) || a.name.localeCompare(b.name);
}

export function buildTree(categories) {
  const usable = (categories || []).filter((c) => c && c.id && c.name && c.urlPath);
  if (usable.length === 0) return [];
  const nodes = new Map(usable.map((c) => [
    String(c.id),
    { ...c, id: String(c.id), children: [] },
  ]));
  nodes.forEach((node) => {
    const parent = nodes.get(String(node.parentId));
    if (parent) parent.children.push(node);
  });
  nodes.forEach((node) => node.children.sort(byPosition));
  const topLevel = Math.min(...usable.map((c) => c.level ?? Infinity));
  return [...nodes.values()].filter((n) => (n.level ?? Infinity) === topLevel).sort(byPosition);
}

function findByName(tree, name) {
  const wanted = normalise(name);
  const stack = [...tree];
  while (stack.length) {
    const node = stack.shift();
    if (normalise(node.name) === wanted) return node;
    stack.push(...node.children);
  }
  return null;
}

export function visibilityQuery(paths) {
  const params = paths.map((_, i) => `$p${i}: String!`).join(', ');
  const fields = paths.map((_, i) => `c${i}: productSearch(phrase: "", page_size: 1, `
    + `filter: [{attribute: "categoryPath", eq: $p${i}}, ${VISIBILITY_FILTER}]) { total_count }`);
  const variables = Object.fromEntries(paths.map((path, i) => [`p${i}`, path]));
  return { query: `query CatalogMenuVisibility(${params}) {\n  ${fields.join('\n  ')}\n}`, variables };
}

async function runQuery(fetchGraphQl, query, variables) {
  const response = await fetchGraphQl(query, { variables });
  if (response?.errors?.length) {
    throw new Error(response.errors.map((e) => e.message).join('; '));
  }
  return response?.data || {};
}

function drawnNodes(tree, lines) {
  const drawn = new Map();
  lines.forEach((line) => {
    const tops = line.name ? [findByName(tree, line.name)].filter(Boolean) : tree;
    tops.flatMap((node) => [node, ...node.children]).forEach((n) => drawn.set(n.id, n));
  });
  return [...drawn.values()];
}

function prune(nodes, checked, visible) {
  return nodes
    .map((node) => ({ ...node, children: prune(node.children, checked, visible) }))
    .filter((node) => !checked.has(node.id) || visible.has(node.id)
      || node.children.some((child) => checked.has(child.id)));
}

const SEARCHES_PER_REQUEST = 25;

async function visibleIds(nodes, fetchGraphQl) {
  const batches = [];
  for (let i = 0; i < nodes.length; i += SEARCHES_PER_REQUEST) {
    batches.push(nodes.slice(i, i + SEARCHES_PER_REQUEST));
  }
  const answers = await Promise.all(batches.map(async (batch) => {
    const { query, variables } = visibilityQuery(batch.map((n) => n.urlPath));
    const data = await runQuery(fetchGraphQl, query, variables);
    return batch.filter((_, i) => (data[`c${i}`]?.total_count ?? 0) > 0);
  }));
  return new Set(answers.flat().map((n) => n.id));
}

async function keepVisible(tree, lines, fetchGraphQl) {
  const nodes = drawnNodes(tree, lines);
  if (nodes.length === 0) return tree;
  const visible = await visibleIds(nodes, fetchGraphQl);
  return prune(tree, new Set(nodes.map((n) => n.id)), visible);
}

function hrefFor(node, links) {
  return links.get(pathKey(node.urlPath)) || `/${node.urlPath}`;
}

function entryFor(document, node, links) {
  const li = document.createElement('li');
  const link = document.createElement('a');
  link.href = hrefFor(node, links);
  link.textContent = node.name;
  li.append(link);
  if (node.children.length) {
    const list = document.createElement('ul');
    node.children.forEach((child) => {
      const item = document.createElement('li');
      const childLink = document.createElement('a');
      childLink.href = hrefFor(child, links);
      childLink.textContent = child.name;
      item.append(childLink);
      list.append(item);
    });
    li.append(list);
  }
  return li;
}

function plainEntry(document, text) {
  const li = document.createElement('li');
  li.textContent = text;
  return li;
}

function renderLine(line, tree, logger, links) {
  const document = line.li.ownerDocument;
  if (!line.name) {
    line.li.replaceWith(...tree.map((node) => entryFor(document, node, links)));
    return;
  }
  const node = findByName(tree, line.name);
  if (!node) {
    logger.warn(`catalog-menu: no category named "${line.name}" in this store's menu`);
    line.li.replaceWith(plainEntry(document, line.name));
    return;
  }
  line.li.replaceWith(entryFor(document, node, links));
}

function renderWithoutCatalog(lines) {
  lines.forEach((line) => {
    if (line.name) line.li.replaceWith(plainEntry(line.li.ownerDocument, line.name));
    else line.li.remove();
  });
}

function removeBlock(block) {
  const wrapper = block.closest('.catalog-menu-wrapper') || block;
  const section = wrapper.closest('.section');
  wrapper.remove();
  if (section && section.children.length === 0) section.remove();
}

export async function buildCatalogMenu(block, fetchGraphQl, logger = console) {
  const root = block.closest('main') || block.ownerDocument;
  const lines = findMenuLines(root);
  const links = readPageLinks(block);
  removeBlock(block);
  if (lines.length === 0) return;

  try {
    const data = await runQuery(fetchGraphQl, CATEGORIES_QUERY, { roles: MENU_ROLES });
    let tree = buildTree(data.categories);
    if (FILTER_BY_VISIBLE_PRODUCTS) tree = await keepVisible(tree, lines, fetchGraphQl);
    lines.forEach((line) => renderLine(line, tree, logger, links));
  } catch (error) {
    logger.error(`catalog-menu: could not read the category tree: ${error.message}`);
    renderWithoutCatalog(lines);
  }
}
