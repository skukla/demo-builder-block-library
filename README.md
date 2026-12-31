# Demo Builder Block Library

Edge Delivery Services blocks that Demo Builder adds to a storefront. It copies the folders under `blocks/`.

## catalog-menu

Builds the storefront's menu from the Commerce category tree. In the nav document, type one line in the menu list:

```
Commerce: All                 one menu entry for each top-level category
Commerce: Office Furniture    that category, with its sub-categories as links
```

Then put a one-cell `catalog-menu` table anywhere in the nav document.

- Lines typed by hand stay as typed, in their place.
- Categories are matched by name. Capital letters and extra spaces do not matter.
- To hide a category, turn off **Include in Menu** on it in Commerce.
- Each link opens `/<category url path>`. To send a category to another page, add a row to the table with the
  category's url path and the page:

  ```
  catalog-menu
  office-furniture | /furniture
  ```

- A category with nothing the shopper can buy is left out.

The storefront needs the Adobe Commerce boilerplate, with `CS_FETCH_GRAPHQL` exported from `scripts/commerce.js`.

## License

Apache-2.0
