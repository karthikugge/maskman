CREATE TABLE IF NOT EXISTS mm_campaigns (
 id text PRIMARY KEY, merchant text NOT NULL, network text NOT NULL, label text NOT NULL,
 category text NOT NULL, rate integer NOT NULL CHECK(rate BETWEEN 0 AND 10000),
 expires bigint NOT NULL, enabled integer NOT NULL DEFAULT 0, channel text NOT NULL
);
CREATE INDEX IF NOT EXISTS mm_campaign_match ON mm_campaigns(merchant,enabled,expires);
CREATE TABLE IF NOT EXISTS mm_products (
 id text PRIMARY KEY, merchant text NOT NULL, url text NOT NULL, title text NOT NULL,
 category text NOT NULL, price integer, stock text NOT NULL, prior integer,
 checked bigint, expires bigint, created bigint NOT NULL, source text
);
CREATE INDEX IF NOT EXISTS mm_product_lookup ON mm_products(merchant,category,created);
CREATE TABLE IF NOT EXISTS mm_prices (
 product text NOT NULL REFERENCES mm_products(id), observed bigint NOT NULL, price integer NOT NULL, stock text NOT NULL, PRIMARY KEY(product,observed)
);
CREATE TABLE IF NOT EXISTS mm_links (
 id text PRIMARY KEY, product text NOT NULL REFERENCES mm_products(id), campaign text NOT NULL,
 destination text NOT NULL, created bigint NOT NULL, health text NOT NULL, channel text NOT NULL,
 UNIQUE(product,campaign,channel)
);
CREATE INDEX IF NOT EXISTS mm_newest ON mm_links(created DESC);
CREATE TABLE IF NOT EXISTS mm_jobs (
 id text PRIMARY KEY, link text NOT NULL REFERENCES mm_links(id), channel text NOT NULL,
 scheduled bigint NOT NULL, expires bigint NOT NULL, state text NOT NULL, body text NOT NULL, reason text,
 UNIQUE(link,channel,scheduled)
);
CREATE INDEX IF NOT EXISTS mm_queue ON mm_jobs(state,scheduled);
CREATE TABLE IF NOT EXISTS mm_clicks (
 id text PRIMARY KEY, link text NOT NULL REFERENCES mm_links(id), platform text NOT NULL, occurred bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS mm_click_link ON mm_clicks(link,occurred);
CREATE TABLE IF NOT EXISTS mm_commissions (
 id text PRIMARY KEY, link text NOT NULL REFERENCES mm_links(id), amount integer NOT NULL CHECK(amount>=0),
 state text NOT NULL CHECK(state IN ('estimated','pending','approved','paid','rejected')), updated bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS mm_sales ON mm_commissions(link,state);
CREATE TABLE IF NOT EXISTS mm_events (id text PRIMARY KEY, occurred bigint NOT NULL, action text NOT NULL, message text NOT NULL);
CREATE INDEX IF NOT EXISTS mm_audit ON mm_events(occurred DESC);
CREATE TABLE IF NOT EXISTS mm_callbacks (id text PRIMARY KEY, received bigint NOT NULL);
CREATE TABLE IF NOT EXISTS mm_accounts (
 network text PRIMARY KEY, marketplace text NOT NULL, tracking_id text NOT NULL,
 website text NOT NULL, confirmed integer NOT NULL CHECK(confirmed IN (0,1)), updated bigint NOT NULL
);
CREATE INDEX IF NOT EXISTS mm_link_page ON mm_links(created DESC,id);
CREATE INDEX IF NOT EXISTS mm_product_page ON mm_products(created DESC,id);
CREATE INDEX IF NOT EXISTS mm_link_campaign ON mm_links(campaign);

CREATE TABLE IF NOT EXISTS mm_amazon_api (link text PRIMARY KEY REFERENCES mm_links(id), verified bigint NOT NULL);
CREATE INDEX IF NOT EXISTS mm_api_expiry ON mm_amazon_api(verified);
