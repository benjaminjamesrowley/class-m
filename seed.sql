-- Idempotent seed data for the 6 starter Class-M stories and 4 authors.
-- Apply locally:  npx wrangler d1 execute class-m-submissions --local --file=./seed.sql
-- Apply remotely: npx wrangler d1 execute class-m-submissions --remote --file=./seed.sql

INSERT OR IGNORE INTO authors (id, name, bio_markdown, bio_html, website) VALUES ('clara-vance', 'Clara Vance', 'Clara Vance writes quiet science fiction and failed love letters from a damp flat in Bristol. Her stories have been politely declined by three continents.', '<p>Clara Vance writes quiet science fiction and failed love letters from a damp flat in Bristol. Her stories have been politely declined by three continents.</p>
', 'https://example.com/clara-vance');
INSERT OR IGNORE INTO authors (id, name, bio_markdown, bio_html, website) VALUES ('julian-mercer', 'Julian Mercer', 'Julian Mercer writes short horror and speculative miniatures between shifts at a secondhand bookshop.', '<p>Julian Mercer writes short horror and speculative miniatures between shifts at a secondhand bookshop.</p>
', '');
INSERT OR IGNORE INTO authors (id, name, bio_markdown, bio_html, website) VALUES ('nadia-okafor', 'Nadia Okafor', 'Nadia Okafor collects form rejection emails like pressed wildflowers. She lives in Manchester and drinks too much black tea.', '<p>Nadia Okafor collects form rejection emails like pressed wildflowers. She lives in Manchester and drinks too much black tea.</p>
', 'https://example.com/nadia-okafor');
INSERT OR IGNORE INTO authors (id, name, bio_markdown, bio_html, website) VALUES ('tomas-halvorsen', 'Tomas Halvorsen', 'Tomas Halvorsen is a former night-shift ferry clerk whose flash fiction mostly concerns fog, faulty radios, and unreturned library books.', '<p>Tomas Halvorsen is a former night-shift ferry clerk whose flash fiction mostly concerns fog, faulty radios, and unreturned library books.</p>
', 'https://example.com/tomas-halvorsen');

INSERT OR IGNORE INTO submissions (id, status, title, slug, author_id, author_name, email, author_bio, author_website, genres_json, rejected_by_json, suggested_publications_json, word_count, markdown, rendered_html, referral_source, referral_detail, promo_code, stripe_session_id, published_url, status_reason, created_at, updated_at, published_at) VALUES ('seed-form-letter-412', 'published', 'Form Letter #412', 'form-letter-412', 'nadia-okafor', 'Nadia Okafor', 'archive@class-m.org', 'Nadia Okafor collects form rejection emails like pressed wildflowers. She lives in Manchester and drinks too much black tea.', 'https://example.com/nadia-okafor', '["Humor / Satire","Literary","Experimental"]', '["New Yorker, The","Paris Review, The","Tin House","McSweeney''s Quarterly Concern","Granta","AGNI"]', '[]', 215, 'Dear Contributor,

Thank you for giving us the opportunity to read your life''s work during our brief window between the second Tuesday of Mercury in retrograde and lunch.

Although we found much to admire—particularly your brave decision to use the word *incandescent* twice in one paragraph—we regret that your submission does not quite fit our current editorial needs. Please understand that we receive forty thousand manuscripts a week, most of them written by our roommates'' cousins, and space in our upcoming quarterly issue is severely limited by the fact that we forgot to pay the printer.

Do not be discouraged. Rejection is an essential part of the literary ecosystem, much like unpaid internships and tote bags that cost forty-eight dollars. Many of our favorite authors were rejected hundreds of times before inheriting a vineyard in Vermont.

We wish you the very best of luck placing this piece elsewhere—ideally somewhere far enough from our inbox that we do not have to pretend we read past page one.

Warmly,

The Masthead (an unpaid intern named Greg, using a shared Gmail account)', '<p>Dear Contributor,</p>
<p>Thank you for giving us the opportunity to read your life’s work during our brief window between the second Tuesday of Mercury in retrograde and lunch.</p>
<p>Although we found much to admire—particularly your brave decision to use the word <em>incandescent</em> twice in one paragraph—we regret that your submission does not quite fit our current editorial needs. Please understand that we receive forty thousand manuscripts a week, most of them written by our roommates’ cousins, and space in our upcoming quarterly issue is severely limited by the fact that we forgot to pay the printer.</p>
<p>Do not be discouraged. Rejection is an essential part of the literary ecosystem, much like unpaid internships and tote bags that cost forty-eight dollars. Many of our favorite authors were rejected hundreds of times before inheriting a vineyard in Vermont.</p>
<p>We wish you the very best of luck placing this piece elsewhere—ideally somewhere far enough from our inbox that we do not have to pretend we read past page one.</p>
<p>Warmly,</p>
<p>The Masthead (an unpaid intern named Greg, using a shared Gmail account)</p>
', 'Seed Archive', '', 'SEED', 'seed', '/story/form-letter-412/', '', '2026-12-01 12:00:00', '2026-12-01 12:00:00', '2026-12-01 12:00:00');
INSERT OR IGNORE INTO submissions (id, status, title, slug, author_id, author_name, email, author_bio, author_website, genres_json, rejected_by_json, suggested_publications_json, word_count, markdown, rendered_html, referral_source, referral_detail, promo_code, stripe_session_id, published_url, status_reason, created_at, updated_at, published_at) VALUES ('seed-notes-on-a-condemned-pier', 'published', 'Notes on a Condemned Pier', 'notes-on-a-condemned-pier', 'tomas-halvorsen', 'Tomas Halvorsen', 'archive@class-m.org', 'Tomas Halvorsen is a former night-shift ferry clerk whose flash fiction mostly concerns fog, faulty radios, and unreturned library books.', 'https://example.com/tomas-halvorsen', '["Literary","Realism"]', '["Granta","Paris Review, The","New Yorker, The","Stinging Fly, The","Ploughshares"]', '[]', 286, 'The council nailed the yellow notice to the third bollard in October, and by November the gulls had eaten the date off the bottom.

My father kept walking out there anyway, thermos tucked under his arm like a rolled newspaper. He said a pier did not stop being a pier just because an engineer in a dry office had lost his nerve. Every morning he sat on the salt-bleached bench beside the rusted winch, unscrewed the silver cap, and watched the mail boat miss the headland by a mile.

Once I asked him what he was waiting to see. He looked down at the planks, where the sea showed through in thin grey strips.

"Nothing," he said. "That''s the whole point of a horizon."

In January a storm took the last forty feet cleanly, as if someone had snapped a biscuit. The bench went with it, and the winch, and the yellow notice with the missing date. When I drove him down to look at the gap, he stood by the chain-link fence for a long time without taking his hands out of his pockets.

"Well," he said at last. "Shorter walk now."

We drank the coffee sitting on the tailgate of the car with the heater blowing warm dust at our knees. Out beyond the pilings, a single buoy kept nodding to itself in the swell, keeping time for ships that had stopped calling twenty years ago. Neither of us mentioned the spring. We just sat there watching the water rearrange the light until the thermos was empty.', '<p>The council nailed the yellow notice to the third bollard in October, and by November the gulls had eaten the date off the bottom.</p>
<p>My father kept walking out there anyway, thermos tucked under his arm like a rolled newspaper. He said a pier did not stop being a pier just because an engineer in a dry office had lost his nerve. Every morning he sat on the salt-bleached bench beside the rusted winch, unscrewed the silver cap, and watched the mail boat miss the headland by a mile.</p>
<p>Once I asked him what he was waiting to see. He looked down at the planks, where the sea showed through in thin grey strips.</p>
<p>“Nothing,” he said. “That’s the whole point of a horizon.”</p>
<p>In January a storm took the last forty feet cleanly, as if someone had snapped a biscuit. The bench went with it, and the winch, and the yellow notice with the missing date. When I drove him down to look at the gap, he stood by the chain-link fence for a long time without taking his hands out of his pockets.</p>
<p>“Well,” he said at last. “Shorter walk now.”</p>
<p>We drank the coffee sitting on the tailgate of the car with the heater blowing warm dust at our knees. Out beyond the pilings, a single buoy kept nodding to itself in the swell, keeping time for ships that had stopped calling twenty years ago. Neither of us mentioned the spring. We just sat there watching the water rearrange the light until the thermos was empty.</p>
', 'Seed Archive', '', 'SEED', 'seed', '/story/notes-on-a-condemned-pier/', '', '2026-11-19 12:00:00', '2026-11-19 12:00:00', '2026-11-19 12:00:00');
INSERT OR IGNORE INTO submissions (id, status, title, slug, author_id, author_name, email, author_bio, author_website, genres_json, rejected_by_json, suggested_publications_json, word_count, markdown, rendered_html, referral_source, referral_detail, promo_code, stripe_session_id, published_url, status_reason, created_at, updated_at, published_at) VALUES ('seed-orbit-decay-for-beginners', 'published', 'Orbit Decay for Beginners', 'orbit-decay-for-beginners', 'clara-vance', 'Clara Vance', 'archive@class-m.org', 'Clara Vance writes quiet science fiction and failed love letters from a damp flat in Bristol. Her stories have been politely declined by three continents.', 'https://example.com/clara-vance', '["Sci-Fi","Speculative","Literary"]', '["Clarkesworld Magazine","Uncanny Magazine","Strange Horizons","Tin House"]', '[]', 229, 'The astronomy textbook promised that red dwarfs burn so slowly none of them has ever died since the universe began.

I read that sentence aloud to Martin while we were packing the kitchen into banana boxes. He was wrapping the chipped blue mugs in last Sunday''s arts supplement and did not look up.

"Sounds exhausting," he said. "Ten trillion years of lukewarm."

"Ten trillion years of refusing to go out," I corrected.

He taped the box shut with two neat strips of brown paper and wrote *FRAGILE / MISC* across the lid in black marker, which felt unnecessarily accurate as a summary of the last four years. Outside, the streetlights had just clicked on in their dim orange wave down the hill, one after another, like a slow argument resolving itself.

After he carried the last box down to the van, I stayed in the empty kitchen and listened to the fridge hum. Without the table, the room echoed slightly. On the windowsill sat the small brass telescope we had bought at a car boot sale in Devon and used exactly twice—once for the moon, and once to spy on the neighbor''s impossibly tidy greenhouse.

I picked it up, wiped a thumbprint off the lens, and aimed it at the patch of dark sky between the chimneys. Nothing bright was out tonight. Only the faint, stubborn dust that never makes the star charts.', '<p>The astronomy textbook promised that red dwarfs burn so slowly none of them has ever died since the universe began.</p>
<p>I read that sentence aloud to Martin while we were packing the kitchen into banana boxes. He was wrapping the chipped blue mugs in last Sunday’s arts supplement and did not look up.</p>
<p>“Sounds exhausting,” he said. “Ten trillion years of lukewarm.”</p>
<p>“Ten trillion years of refusing to go out,” I corrected.</p>
<p>He taped the box shut with two neat strips of brown paper and wrote <em>FRAGILE / MISC</em> across the lid in black marker, which felt unnecessarily accurate as a summary of the last four years. Outside, the streetlights had just clicked on in their dim orange wave down the hill, one after another, like a slow argument resolving itself.</p>
<p>After he carried the last box down to the van, I stayed in the empty kitchen and listened to the fridge hum. Without the table, the room echoed slightly. On the windowsill sat the small brass telescope we had bought at a car boot sale in Devon and used exactly twice—once for the moon, and once to spy on the neighbor’s impossibly tidy greenhouse.</p>
<p>I picked it up, wiped a thumbprint off the lens, and aimed it at the patch of dark sky between the chimneys. Nothing bright was out tonight. Only the faint, stubborn dust that never makes the star charts.</p>
', 'Seed Archive', '', 'SEED', 'seed', '/story/orbit-decay-for-beginners/', '', '2026-12-05 12:00:00', '2026-12-05 12:00:00', '2026-12-05 12:00:00');
INSERT OR IGNORE INTO submissions (id, status, title, slug, author_id, author_name, email, author_bio, author_website, genres_json, rejected_by_json, suggested_publications_json, word_count, markdown, rendered_html, referral_source, referral_detail, promo_code, stripe_session_id, published_url, status_reason, created_at, updated_at, published_at) VALUES ('seed-the-cartographers-chalk', 'published', 'The Cartographer''s Chalk', 'the-cartographers-chalk', 'tomas-halvorsen', 'Tomas Halvorsen', 'archive@class-m.org', 'Tomas Halvorsen is a former night-shift ferry clerk whose flash fiction mostly concerns fog, faulty radios, and unreturned library books.', 'https://example.com/tomas-halvorsen', '["Fantasy","Flash Fiction"]', '["Beneath Ceaseless Skies","SmokeLong Quarterly","Wigleaf","Clarkesworld Magazine"]', '[]', 204, 'Every map sold in the lower quarter had at least one deliberate lie drawn into the margins—a nonexistent well, a bridge that ended mid-river, a lane that curved back onto itself.

Guild law required it. Without an error, the thieves could copy a plate and claim it as their own.

Old Beren took the rule further than anyone. In the corners of his harbor charts he drew tiny islands no sailor had ever sighted, complete with soundings, anchorages, and the names of inns that served salt cod on Fridays. When apprentices laughed at him, he tapped the nib against his inkwell and said a map should leave room for mercy.

The winter the ice locked the main channel, a coal barge drifted off course in the fog for three days. Its captain, half-blind from salt spray, navigated by one of Beren''s cheap tavern charts—the one with the fictional cove tucked behind Needle Rock.

They dropped anchor in calm water by midnight and burned driftwood till dawn. When the fog lifted, there was no cove, no inn, and no Needle Rock; only open sea and the harbor bell ringing half a mile to port. The captain paid Beren twice the guild rate anyway.', '<p>Every map sold in the lower quarter had at least one deliberate lie drawn into the margins—a nonexistent well, a bridge that ended mid-river, a lane that curved back onto itself.</p>
<p>Guild law required it. Without an error, the thieves could copy a plate and claim it as their own.</p>
<p>Old Beren took the rule further than anyone. In the corners of his harbor charts he drew tiny islands no sailor had ever sighted, complete with soundings, anchorages, and the names of inns that served salt cod on Fridays. When apprentices laughed at him, he tapped the nib against his inkwell and said a map should leave room for mercy.</p>
<p>The winter the ice locked the main channel, a coal barge drifted off course in the fog for three days. Its captain, half-blind from salt spray, navigated by one of Beren’s cheap tavern charts—the one with the fictional cove tucked behind Needle Rock.</p>
<p>They dropped anchor in calm water by midnight and burned driftwood till dawn. When the fog lifted, there was no cove, no inn, and no Needle Rock; only open sea and the harbor bell ringing half a mile to port. The captain paid Beren twice the guild rate anyway.</p>
', 'Seed Archive', '', 'SEED', 'seed', '/story/the-cartographers-chalk/', '', '2026-12-09 12:00:00', '2026-12-09 12:00:00', '2026-12-09 12:00:00');
INSERT OR IGNORE INTO submissions (id, status, title, slug, author_id, author_name, email, author_bio, author_website, genres_json, rejected_by_json, suggested_publications_json, word_count, markdown, rendered_html, referral_source, referral_detail, promo_code, stripe_session_id, published_url, status_reason, created_at, updated_at, published_at) VALUES ('seed-the-seventh-floor-has-no-windows', 'published', 'The Seventh Floor Has No Windows', 'the-seventh-floor-has-no-windows', 'julian-mercer', 'Julian Mercer', 'archive@class-m.org', 'Julian Mercer writes short horror and speculative miniatures between shifts at a secondhand bookshop.', '', '["Horror","Speculative"]', '["Nightmare Magazine","Apex Magazine","Strange Horizons","Dark Magazine, The"]', '[]', 254, 'The lift only stopped on seven when it was raining hard enough to rattle the lobby doors.

New tenants always thought it was a wiring fault. They would press *G*, watch the brass arrow hesitate between six and eight, and sigh when the doors slid open onto a corridor smelling of wet wool and old radiator paint. There were twelve doors on seven, each numbered in neat black stencil, though the building directory in the foyer jumped straight from *6F* to *Roof Access*.

Mrs. Halstead in 4B told me never to step over the threshold, even if someone called my name.

"Especially if they use the voice of somebody you owe money to," she added, locking all three bolts on her door.

Last Tuesday the storm knocked out the streetlamps along Mercer Street, and the lift drifted to a halt on seven with the ceiling bulb flickering amber. The corridor was empty as usual, except that door *7C* stood ajar by two inches. Warm lamplight spilled across the linoleum. Someone inside was whistling the tune from the kettle commercial they stopped airing in 2006.

I pressed *Door Close* until my thumb went white. Just before the brass panels met, a hand rested lightly against the doorframe—dry, polite, wearing a watch with no hands—and tapped twice, the way a neighbor taps to say *no rush, catch you tomorrow*.

I took the stairs all week. Yesterday it started to rain again.', '<p>The lift only stopped on seven when it was raining hard enough to rattle the lobby doors.</p>
<p>New tenants always thought it was a wiring fault. They would press <em>G</em>, watch the brass arrow hesitate between six and eight, and sigh when the doors slid open onto a corridor smelling of wet wool and old radiator paint. There were twelve doors on seven, each numbered in neat black stencil, though the building directory in the foyer jumped straight from <em>6F</em> to <em>Roof Access</em>.</p>
<p>Mrs. Halstead in 4B told me never to step over the threshold, even if someone called my name.</p>
<p>“Especially if they use the voice of somebody you owe money to,” she added, locking all three bolts on her door.</p>
<p>Last Tuesday the storm knocked out the streetlamps along Mercer Street, and the lift drifted to a halt on seven with the ceiling bulb flickering amber. The corridor was empty as usual, except that door <em>7C</em> stood ajar by two inches. Warm lamplight spilled across the linoleum. Someone inside was whistling the tune from the kettle commercial they stopped airing in 2006.</p>
<p>I pressed <em>Door Close</em> until my thumb went white. Just before the brass panels met, a hand rested lightly against the doorframe—dry, polite, wearing a watch with no hands—and tapped twice, the way a neighbor taps to say <em>no rush, catch you tomorrow</em>.</p>
<p>I took the stairs all week. Yesterday it started to rain again.</p>
', 'Seed Archive', '', 'SEED', 'seed', '/story/the-seventh-floor-has-no-windows/', '', '2026-11-24 12:00:00', '2026-11-24 12:00:00', '2026-11-24 12:00:00');
INSERT OR IGNORE INTO submissions (id, status, title, slug, author_id, author_name, email, author_bio, author_website, genres_json, rejected_by_json, suggested_publications_json, word_count, markdown, rendered_html, referral_source, referral_detail, promo_code, stripe_session_id, published_url, status_reason, created_at, updated_at, published_at) VALUES ('seed-the-telemetry-of-small-regrets', 'published', 'The Telemetry of Small Regrets', 'the-telemetry-of-small-regrets', 'clara-vance', 'Clara Vance', 'archive@class-m.org', 'Clara Vance writes quiet science fiction and failed love letters from a damp flat in Bristol. Her stories have been politely declined by three continents.', 'https://example.com/clara-vance', '["Sci-Fi","Flash Fiction"]', '["Clarkesworld Magazine","Lightspeed Magazine","Asimov''s Science Fiction","New Yorker, The"]', '[]', 238, 'Every Tuesday at 04:00 station time, the outer relay picked up a voice reciting grocery lists from 1998.

We logged it under *atmospheric drift*, because the manual had no category for nostalgia traveling at the speed of light. Three tins of peaches. A packet of fuses. Tell your sister not to buy the green coat.

My shift partner, Ilyas, used to sit with his boots propped on the console and mouth the words along with the static. He swore the speaker sounded like his grandmother, though the signal originated from a dead satellite launched by a telecom company in Osaka that went bankrupt before he was born.

"Still cheaper than therapy," he said once, adjusting the gain until the hiss softened to rain.

When the decommission order finally arrived, we were told to wipe the buffer and point the dish toward the inner rings, where the freighters needed clean weather reports. I stood with my thumb over the purge switch for four minutes while a stranger thirty years dead reminded someone to defrost the chicken.

In the end I copied the last twelve seconds onto the spare diagnostic tape and hid it behind the coffee filters. Nobody checks behind the coffee filters. And if the next crew ever wonders why the calibration tone hums slightly sharp, let them think it is just an old machine remembering how to speak.', '<p>Every Tuesday at 04:00 station time, the outer relay picked up a voice reciting grocery lists from 1998.</p>
<p>We logged it under <em>atmospheric drift</em>, because the manual had no category for nostalgia traveling at the speed of light. Three tins of peaches. A packet of fuses. Tell your sister not to buy the green coat.</p>
<p>My shift partner, Ilyas, used to sit with his boots propped on the console and mouth the words along with the static. He swore the speaker sounded like his grandmother, though the signal originated from a dead satellite launched by a telecom company in Osaka that went bankrupt before he was born.</p>
<p>“Still cheaper than therapy,” he said once, adjusting the gain until the hiss softened to rain.</p>
<p>When the decommission order finally arrived, we were told to wipe the buffer and point the dish toward the inner rings, where the freighters needed clean weather reports. I stood with my thumb over the purge switch for four minutes while a stranger thirty years dead reminded someone to defrost the chicken.</p>
<p>In the end I copied the last twelve seconds onto the spare diagnostic tape and hid it behind the coffee filters. Nobody checks behind the coffee filters. And if the next crew ever wonders why the calibration tone hums slightly sharp, let them think it is just an old machine remembering how to speak.</p>
', 'Seed Archive', '', 'SEED', 'seed', '/story/the-telemetry-of-small-regrets/', '', '2026-11-12 12:00:00', '2026-11-12 12:00:00', '2026-11-12 12:00:00');
