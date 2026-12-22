const LAST_DAYS = { january: 31, february: 28, march: 31, april: 30, may: 31, june: 30, july: 31, august: 31, september: 30, october: 31, november: 30, december: 31 };
const lastDays = Object.entries(LAST_DAYS)
  .flatMap(([month, day]) => [`${day} ${month}`, `${month} ${day}`, `${day} ${month.slice(0, 3)}`, `${month.slice(0, 3)} ${day}`])
  .join(', ');

/**
 * Things that are named in many ways. A team that rules out MongoDB has not listed every other
 * document database, and the work item that breaks the rule names the one nobody listed.
 *
 * Each family is written as "a ..., like ...": the label finishes that sentence. Names that are
 * also everyday words (Go, Swift, Render, Segment) are left out or only listed with the word that
 * makes them unmistakable, because a false alarm costs more trust than a missed name.
 */
const FAMILIES = {
  'a document database': 'mongodb, mongo, mongodb atlas, couchdb, couchbase, firestore, documentdb, cosmos db, cosmosdb, ravendb, rethinkdb, pouchdb, document store, document database, document db, nosql, non-relational database',
  'a key-value store': 'dynamodb, etcd, riak, aerospike, foundationdb, rocksdb, leveldb, cloudflare kv, key-value store, key-value database, kv store, nosql',
  'a wide-column database': 'cassandra, scylladb, hbase, bigtable, astra db, wide-column store, nosql',
  'a graph database': 'neo4j, amazon neptune, arangodb, janusgraph, dgraph, tigergraph, memgraph, orientdb, graph database, graph db, nosql',
  'a relational database': 'postgresql, postgres, mysql, mariadb, sql server, mssql, oracle database, sqlite, amazon aurora, cockroachdb, yugabytedb, planetscale, relational database',
  'an in-memory store': 'redis, valkey, memcached, keydb, dragonflydb, hazelcast, in-memory database',
  'a vector database': 'pinecone, weaviate, qdrant, milvus, chromadb, pgvector, vector database, vector store',
  'a time-series database': 'influxdb, timescaledb, questdb, opentsdb, time-series database',
  'a search engine': 'elasticsearch, elastic search, opensearch, apache solr, algolia, meilisearch, typesense',
  'a data warehouse': 'snowflake, redshift, bigquery, clickhouse, databricks, azure synapse, apache druid, apache pinot, duckdb, motherduck, teradata, vertica, firebolt, amazon athena, trino, second warehouse, separate warehouse, analytics database, reporting database, data warehouse, starrocks, greenplum, netezza, exasol, analytics warehouse, own warehouse, own database, separate database',
  'a streaming platform': 'kafka, kinesis, apache pulsar, redpanda, apache flink, flink, event hubs, spark streaming, structured streaming, debezium, change data capture, kstreams, ksqldb, pub/sub streaming, streaming inserts, streaming pipeline, streaming, stream processing, real-time, near real-time, event by event, confluent, event stream, live feed, as it happens, the moment it happens, as soon as it happens, within seconds',
  'a message queue': 'rabbitmq, activemq, amazon sqs, sqs, azure service bus, zeromq, nats jetstream, celery, sidekiq, bullmq, resque, message queue, message broker',
  'a job scheduler': 'cron, crontab, cron job, pg_cron, prefect, dagster, luigi, apache oozie, rundeck, jenkins job, cloud scheduler, eventbridge scheduler, task scheduler, celery beat, azure data factory, argo workflows, airflow, scheduled script, scheduled task, scheduled workflow, schedule trigger, systemd timer, windows service, cronjob, node-cron, apscheduler, scheduled job, scheduled query, scheduled queries, power automate, logic apps, n8n, kestra',
  'an API query language': 'graphql, hasura, apollo server, apollo federation, appsync, postgraphile, odata, query language, gql',
  'a remote procedure call protocol': 'grpc, protobuf, protocol buffers, apache thrift, trpc, json-rpc, xml-rpc, rpc, twirp',
  'an XML web service': 'soap, wsdl, soap api, xml-rpc',
  'a region outside the EU': 'us-east, us-west, us-central, us-gov, us-south, ca-central, sa-east, ap-south, ap-southeast, ap-northeast, me-south, af-south, eastus, westus, centralus, us region, us-hosted, us data center, us data centre, us cloud, north virginia, northern virginia, oregon, ohio region, outside the eu, outside europe, hosted in the us, hosted in the united states, servers in the us, american servers, singapore region, mumbai region, sydney region, tokyo region, cross-region, virginia, singapore, sydney, tokyo, mumbai, sao paulo, us bucket, us servers, united states',
  'a public cloud': 'aws, amazon web services, microsoft azure, azure, google cloud, gcp, digitalocean, heroku, vercel, netlify, amazon s3, s3 bucket, aws lambda, ec2, firebase, supabase, public cloud, cloud hosting, cloud provider, cloud service',
  'an outside online service': 'typeform, google forms, surveymonkey, jotform, microsoft forms, qualtrics, form builder, online form, survey tool, online survey, web survey, online service, hosted service, saas, saas tool, outside service, external service, third-party service, airtable, google sheets, google drive, dropbox, notion workspace, notion page, zapier, trello',
  'a cross-platform toolkit': 'flutter, xamarin, ionic, apache cordova, cordova, capacitor, kotlin multiplatform, .net maui, react native, nativescript, cross-platform toolkit',
  'a native app toolkit': 'swiftui, uikit, jetpack compose, compose multiplatform, native screen, native ios, native android, objective-c, written in kotlin, written in swift, separate native apps, native app, swift app, kotlin app, in swift, in kotlin, rewrite in swift, rewrite in kotlin',
  'a tracking or analytics service': 'google analytics, firebase analytics, mixpanel, amplitude analytics, amplitude sdk, appsflyer, adjust sdk, branch.io, hotjar, fullstory, logrocket, microsoft clarity, smartlook, posthog, heap analytics, segment.com, segment sdk, matomo, plausible analytics, facebook sdk, facebook pixel, meta pixel, tiktok pixel, google tag manager, tracking sdk, tracking pixel, tracking script, attribution sdk, session replay, session recording, analytics sdk, third-party analytics, us-hosted analytics, replay vendor, replay tool, screen recording tool, braze, clevertap, moengage, kissmetrics, pendo, snowplow, rudderstack, kochava, tealium',
  'an ad network': 'admob, google ads, google adsense, applovin, unity ads, ironsource, audience network, ad network, ad sdk, advertising sdk, banner ads',
  'a browser framework': 'react, react.js, reactjs, vue, vue.js, vuejs, angular, angularjs, svelte, sveltekit, solidjs, ember.js, next.js, nextjs, nuxt, preact, backbone.js, single page app, single-page application, spa, client-side rendering, rendered on the client, client-side app, client-side, on the client side, drawn on the client, entirely in the browser, alpine.js, web components',
  'a server-side web framework': 'django, ruby on rails, laravel, symfony, spring boot, express.js, fastapi, asp.net, nestjs',
  'a CSS framework': 'tailwind, tailwindcss, bootstrap css, material ui, mui, chakra ui, ant design, bulma, styled-components, css-in-js',
  'a hidden menu': 'hamburger, hamburger menu, burger menu, side menu, side drawer, nav drawer, navigation drawer, off-canvas menu, slide-out menu, drawer menu, collapsible sidebar',
  'a multi-step flow': 'wizard, stepper, multi-step, multi-page form, step-by-step, step by step form, three-step, two-step form, progress stepper, multiple steps',
  'a forced sign-up': 'mandatory account, mandatory registration, require login, require an account, require registration, forced registration, forced sign-up, login wall, sign up first, create an account first, must create an account, must register, must log in, login required, registration required, account required, no guest checkout, remove guest checkout, create an account, create account, log in before, login before, sign in before, sign in to continue, log in to continue, account before, sign-up wall',
  'a sign-in outside company SSO': 'local password, local account, local login, shared login, shared account, shared password, generic account, email and password, username and password, auth0, amazon cognito, cognito, firebase auth, firebase authentication, clerk.dev, skip 2fa, disable 2fa, disable mfa, without mfa, bypass sso, without sso, guest account, own password, own login, same login, password login, without second factor, without a second factor, skip second factor, magic link, sign in with google, google sign-in',
  'a permanent delete': 'hard delete, hard-delete, permanently delete, physically delete, physically remove, delete from, truncate table, drop table, purge, wipe, erase, delete permanently, remove permanently, delete old, delete records, delete rows',
  'a floating point amount': 'float, floats, double precision, floating point, floating-point, js number, javascript number, decimal amount, real number, float64, float32, parsefloat, decimals',
  'a full rollout': 'full rollout, full release, big bang, big-bang release, release to everyone, release to all users, roll out to everyone, 100% rollout, 100% of users, straight to 100%, all users at once, skip staged, skip the staged, without staging, without a flag, phased_release false, phased_release to false, disable phased release, day one release, everyone at once, all customers at once, release immediately, immediate release, turn off phased',
  'a release without sign-off': 'auto deploy, auto-deploy, automatic deploy, auto-merge, skip sign-off, skip review, skip the review, skip approval, without approval, without sign-off, without review, no approval needed, wave it through, bypass approval, self-approve, merge without review, straight to production, straight to prod, deploy automatically, automatically deploy, on every merge, on merge to main, continuous deployment, no sign-off',
  'the weekend': 'weekend, saturday, sunday',
  'the end of the month': `month end, month-end, end of month, end of the month, last day of the month, last working day, ${lastDays}`,
  'a breaking schema change': 'drop column, drop the column, rename column, rename the column, remove column, remove the column, change column type, change the type, alter column, breaking change, breaking schema change, delete column, rename field, remove field, rename the field, remove the field, change the column type, change the data type, drop the old column',
  'logic inside the database': 'stored procedure, stored proc, sproc, plpgsql, pl/sql, t-sql, database trigger, materialized view, database function, create procedure',
  'a notebook': 'notebook, jupyter, jupyter notebook, google colab, databricks notebook, zeppelin',
  'readable personal data': 'pii, personal data, personal information, raw email, plain email, email address, phone number, mobilephone, mobile number, home address, mailing address, mailingaddress, postal address, date of birth, firstname, lastname, first name, last name, full name, passport number, social security number, national insurance number, unmasked, customer names, customer emails, contact details, clear text, cleartext',
  'card data': 'card number, card details, card data, raw card, pan number, cvv, cvc, card security code, 16 digits, payment card, saved cards, stored cards, type the card, credit card details, payment details, cardholder data, primary account number, magnetic stripe',
  'health details': 'diagnosis, medical condition, symptoms, clinic name, treatment, oncology, cardiology, dermatology, psychiatry, gynaecology, gynecology, urology, neurology, paediatrics, pediatrics, radiology, fertility clinic, sexual health, doctor name, name of the doctor, name of the clinic, reason for the visit, appointment type, type of appointment, blood test, x-ray, mri, colonoscopy, surgery, chemotherapy',
  'a marketing message': 'push campaign, marketing push, promotional push, daily push, notification blast, daily deals push, flash sale alert, push blast, email blast, marketing email, newsletter, promo push, promotional notification, marketing notification, daily notification, push every day, flash sale push, on by default',
  'a container platform': 'kubernetes, k8s, helm chart, docker swarm, hashicorp nomad, openshift, amazon ecs, amazon eks, google kubernetes engine, azure kubernetes service, service mesh, istio',
  'a build server': 'jenkins, circleci, travis ci, teamcity, github actions, gitlab ci, azure pipelines, bitbucket pipelines, buildkite, drone ci',
  'an infrastructure tool': 'terraform, opentofu, pulumi, cloudformation, aws cdk, ansible, saltstack, azure bicep',
  'a programming language': 'typescript, coffeescript, golang, kotlin, scala, clojure, elixir, erlang, haskell, perl, php, ruby, java, c#, f#, c++, python, dart, objective-c',
  'a state library': 'redux, zustand, mobx, recoil, jotai, pinia, vuex, xstate',
  'a browser test tool': 'cypress, playwright, selenium, puppeteer, testcafe, webdriverio, nightwatch.js',
  'a payment provider': 'stripe, adyen, braintree, paypal, worldpay, mollie, klarna, checkout.com, authorize.net, razorpay',
  'an AI model provider': 'openai, chatgpt, gpt-4, gpt-5, anthropic, google gemini, mistral ai, cohere, amazon bedrock, deepseek, hugging face, azure openai',
  'an error tracker': 'sentry, bugsnag, rollbar, raygun, crashlytics',
  'a monitoring service': 'datadog, new relic, dynatrace, splunk, honeycomb.io, grafana cloud, appdynamics, prometheus',
  'a feature flag service': 'launchdarkly, split.io, optimizely, unleash, flagsmith, configcat, statsig',
  'an email service': 'sendgrid, mailgun, postmark, amazon ses, mailchimp, sparkpost, mailjet, brevo',
  'a text message service': 'twilio, vonage, messagebird, plivo, amazon sns',
  'a reporting tool': 'tableau, power bi, looker, metabase, apache superset, qlik, redash',
  'a data loading service': 'fivetran, airbyte, stitch data, matillion, informatica, talend, hevo',
  'a weak hash': 'md5, sha1, sha-1, unsalted, plain text password, plaintext password',
  'a separate service': 'microservice, micro-service, separate service, new service, own service, service of its own',
  'a separate codebase': 'separate repo, own repo, its own repo, separate codebase, own codebase, fork the repo, second codebase, separate swift and kotlin apps',
  'a content system': 'wordpress, drupal, contentful, strapi, sanity.io, joomla, webflow',
};

/** One spelling for "real-time", "Real time" and "real_time". */
export const canonical = (term) => String(term).toLowerCase().replace(/[\s_-]+/g, ' ').trim();

const PIECE = /[\p{L}\p{N}+#]+/gu;
// What may stand between the pieces of one name: "real-time", "node.js", "100% rollout".
const WITHIN_NAME = /^(?:[\s_-]{1,3}|[./'’]|% )$/;

/** A name without what stands between its pieces, so "Node.js", "node js" and "nodejs" are one. */
const squeezed = (name) => (name.toLowerCase().match(PIECE) || []).join('');

const familiesByName = new Map();
const namesByFamily = new Map();
let mostPieces = 1;
for (const [family, names] of Object.entries(FAMILIES)) {
  namesByFamily.set(family, names.split(', '));
  for (const name of names.split(', ')) {
    familiesByName.set(squeezed(name), [...(familiesByName.get(squeezed(name)) || []), family]);
    mostPieces = Math.max(mostPieces, name.match(PIECE).length);
  }
}

const lookUp = (key) => familiesByName.get(key) || (key.length > 3 && key.endsWith('s') ? familiesByName.get(key.slice(0, -1)) || familiesByName.get(key.replace(/es$/, '')) : undefined);

export const namesIn = (family) => namesByFamily.get(family) || [];
export const familiesOf = (term) => lookUp(squeezed(term)) || [];

/**
 * Every known name in a text, with the families it belongs to: [{ written, start, end, families }].
 * Reads the text piece by piece and looks names up, longest first. One pattern with every name in
 * it finds the same, but takes longer to prepare than most pages take to draw.
 */
export function conceptsIn(text) {
  const pieces = [...text.matchAll(PIECE)].map((m) => ({ text: m[0].toLowerCase(), start: m.index, end: m.index + m[0].length }));
  const found = [];
  for (let i = 0; i < pieces.length; i += 1) {
    let key = '';
    let best = null;
    for (let j = i; j < pieces.length && j < i + mostPieces; j += 1) {
      if (j > i && !WITHIN_NAME.test(text.slice(pieces[j - 1].end, pieces[j].start))) break;
      key += pieces[j].text;
      const families = lookUp(key);
      if (families) best = { families, last: j };
    }
    if (!best) continue;
    const { start } = pieces[i];
    const { end } = pieces[best.last];
    found.push({ written: text.slice(start, end), start, end, families: best.families });
    i = best.last;
  }
  return found;
}
