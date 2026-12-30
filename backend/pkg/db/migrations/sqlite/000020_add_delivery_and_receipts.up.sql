-- Phase 2: ticks on a private message, the way WhatsApp draws them.
--
-- delivered_at is when the recipient's browser actually had the message: it
-- is stamped as the message goes out to a connected recipient, or when they
-- next connect. One tick means stored, two mean delivered, and read_at turns
-- them green.
--
-- read_receipts is each user's switch for that last step. The green ticks
-- only ever show when both sides keep it on, so nobody learns more about the
-- other than they share themselves.
ALTER TABLE private_messages ADD COLUMN delivered_at DATETIME;
ALTER TABLE users ADD COLUMN read_receipts BOOLEAN NOT NULL DEFAULT 1;
