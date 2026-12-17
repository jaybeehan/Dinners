# What's for dinner? 🍽️

A small GitHub Pages site for picking family dinners. It's built from the **Dinners** Google Sheet, and most dinners are ground beef or chicken breast.

**Tabs**
- **Tonight**: filter by protein and effort, then tap *Pick for me*. Picks favour dinners you haven't made recently. Tap *We're making this* to log it.
- **This week**: plans 5 or 7 nights. Beef and chicken alternate, there's an optional lazy Friday, and one new idea goes on the weekend. 🔒 keeps a night when you re-plan, 🔄 swaps one night, and 📋 copies the plan.
- **Groceries**: a checklist built from the week's remaining nights, grouped by store section. Quantities add up across the week, beef and chicken totals show at the top, and you can hide pantry staples and copy the list.
- **Tonight** also shows tonight's planned dinner and what to move from the freezer for tomorrow. *Got something to use up?* finds dinners that use what's in the fridge.
- **Share** on the week plan makes a link that loads the same plan on another phone.
- **All dinners**: search, set ⭐ favourites, and sort by longest since you last made it.
- **Try new**: the sheet's *Unattempted ideas* tab. *Keep it* moves an idea into the family list.

## Data
- `data/dinners.json` is a snapshot of the sheet with protein/effort tags and recipe links, and `data/ingredients.json` holds a rough grocery list for each dinner (sections: Meat, Produce, Dairy & eggs, Bakery, Frozen, Pantry).
- If the sheet is shared as **Anyone with the link → Viewer**, the site reads it live, so new rows show up right away. Rows it doesn't recognize get auto-tagged from their names. You can add optional columns to override the tags: **C = protein** (beef, chicken, pork, meatless, other), **D = effort** (quick, normal, lazy, weekend) and **E = notes**. New dinners won't appear on the grocery list until they're added to `ingredients.json`. Link chips don't come through the live read, so a pasted plain URL in column B works best. Otherwise the site links to a recipe or YouTube search.
- History, favourites, kept ideas and the week plan are stored in each browser (localStorage). They don't sync between devices.

## Files
`index.html`, `style.css` and `app.js` are plain static files with no build step.
