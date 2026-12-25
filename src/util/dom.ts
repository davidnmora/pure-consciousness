type Child = Node | string | null | undefined | false;

/** el('p.note', { title: 'x', onclick }, 'text', child) */
export function el<K extends keyof HTMLElementTagNameMap>(spec: K | `${K}.${string}`, props: Record<string, unknown> | null = null, ...children: Child[]): HTMLElementTagNameMap[K] {
	const [tag, ...classes] = spec.split('.');
	const node = document.createElement(tag) as HTMLElementTagNameMap[K];
	if (classes.length) node.className = classes.join(' ');
	for (const [key, value] of Object.entries(props ?? {})) {
		if (value === undefined || value === null || value === false) continue;
		if (key.startsWith('on')) node.addEventListener(key.slice(2), value as EventListener);
		else if (key === 'html') node.innerHTML = value as string;
		else node.setAttribute(key, value === true ? '' : String(value));
	}
	for (const c of children) if (c) node.append(c);
	return node;
}
