type QuoteCostSection<LineItem extends { id: string }> = {
  lineItems: LineItem[]
  deletedTemplateFields?: string[]
}

export function getActiveQuoteTemplateLines<Definition extends { field: string }>(
  definitions: Definition[],
  deletedFields?: readonly string[],
) {
  return definitions.filter(({ field }) => !deletedFields?.includes(field))
}

export function deleteQuoteCostLine<LineItem extends { id: string }, Section extends QuoteCostSection<LineItem>>(
  section: Section,
  lineItemId: string,
  templateField?: string | null,
): Section {
  const lineItems = section.lineItems.filter((item) => item.id !== lineItemId)
  if (!templateField) return { ...section, lineItems }

  return {
    ...section,
    lineItems,
    deletedTemplateFields: [...new Set([...(section.deletedTemplateFields ?? []), templateField])],
  }
}

export function updateQuoteCostLine<Item extends { id: string }>(
  section: QuoteCostSection<Item>,
  displayedItem: Item,
  update: (item: Item) => Item,
  templateField?: string | null,
): Item[] {
  if (templateField && section.deletedTemplateFields?.includes(templateField)) return section.lineItems

  const index = section.lineItems.findIndex((item) => item.id === displayedItem.id)
  if (index === -1) {
    if (!templateField) return section.lineItems
    // Older inspection quotes can display template rows missing from the saved section.
    return [...section.lineItems, update(displayedItem)]
  }

  return section.lineItems.map((item, itemIndex) => itemIndex === index ? update(item) : item)
}
