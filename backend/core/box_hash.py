"""A short fingerprint of the boxes of one image, for the save check.

The apps and the web page get it with the image ("boxes_hash") and send it back with a
save ("base_boxes_hash"). When the boxes on the server no longer match it, someone else
(a person or the AI admin) changed them in the meantime, and the save is refused instead
of overwriting their work. Only the class and the position count: a status change, a
review or a quality note does not change the fingerprint.
"""
import hashlib


def boxes_hash(rows):
    """rows: (class_label_id, x_center, y_center, width, height) for every box, in any order."""
    parts = sorted(
        f'{int(c)}:{round(float(x), 5)}:{round(float(y), 5)}:{round(float(w), 5)}:{round(float(h), 5)}'
        for c, x, y, w, h in rows
    )
    return hashlib.sha1('|'.join(parts).encode()).hexdigest()[:16]


def hash_of_image(image):
    """The fingerprint of the boxes stored now. Uses prefetched boxes when there are some."""
    return boxes_hash((a.class_label_id, a.x_center, a.y_center, a.width, a.height)
                      for a in image.annotations.all())


def hash_of_request(boxes):
    """The fingerprint of the boxes in a save request (validated serializer data)."""
    return boxes_hash((b['class_label_id'], b['x_center'], b['y_center'], b['width'], b['height'])
                      for b in boxes)
