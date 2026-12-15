# Gallery

## Preview a photo in your browser

Open the portfolio with `?gallery=edit#gallery` at the end of the URL. Choose images or drop them into **Preview your photos**. JPG, PNG, WebP and GIF are supported. The editor stores photos locally in IndexedDB on this browser profile and origin. Reopen the same editor URL to see or remove them. Normal visitors see the published gallery.

## Publish a photo

1. Copy the image into `assets/gallery/`.
2. In `index.html`, duplicate one of the existing `<figure class="gallery-card">` elements within `#galleryGrid`.
3. Set the link’s `href` and the image’s `src` to the new relative path. Update the `alt`, accessible link label, `data-caption` and visible `figcaption`.
4. Commit the image and the updated HTML to the GitHub Pages publishing branch.

Use the exact filename and capitalization when writing paths.
