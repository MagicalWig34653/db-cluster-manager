// A table that does not fit its container never scrolls sideways. It first lets
// its cells wrap and, if that is not enough, shows every row as a block with the
// column heading above each value, so the name and all actions stay visible.
// The styles for data-wrap and data-stacked are in app.css.

export function stackWhenNarrow(box: HTMLElement) {
	const table = box.querySelector('table')!;
	const fits = () => table.scrollWidth <= box.clientWidth + 1;

	// Block layout drops the implicit table roles in some browsers, and the
	// column headings become per-cell labels.
	function annotate() {
		const headings = [...table.querySelectorAll('thead th')].map((th) => th.textContent?.trim() ?? '');
		table.setAttribute('role', 'table');
		for (const el of table.querySelectorAll('thead, tbody')) el.setAttribute('role', 'rowgroup');
		for (const el of table.querySelectorAll('tr')) el.setAttribute('role', 'row');
		for (const el of table.querySelectorAll('th')) el.setAttribute('role', 'columnheader');
		for (const row of table.querySelectorAll('tbody tr')) {
			[...row.children].forEach((cell, i) => {
				cell.setAttribute('role', 'cell');
				if (!cell.hasAttribute('colspan') && headings[i]) cell.setAttribute('data-label', headings[i]);
			});
		}
	}

	function layout() {
		// Keep the height while measuring so that the page does not jump.
		box.style.minHeight = `${box.offsetHeight}px`;
		delete box.dataset.wrap;
		delete box.dataset.stacked;
		annotate();
		if (!fits()) {
			box.dataset.wrap = '';
			if (!fits()) box.dataset.stacked = '';
		}
		box.style.minHeight = '';
	}

	let width = -1;
	const resize = new ResizeObserver(() => {
		if (box.clientWidth === width) return;
		width = box.clientWidth;
		layout();
	});
	resize.observe(box);
	// Attributes are not observed: layout() only changes attributes.
	const content = new MutationObserver(layout);
	content.observe(table, { childList: true, subtree: true, characterData: true });
	layout();

	return {
		destroy() {
			resize.disconnect();
			content.disconnect();
		}
	};
}
