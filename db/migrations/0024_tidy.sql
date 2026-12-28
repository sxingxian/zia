-- Zia 0024: old reports and ended sign-ins now go by the clock of the app's Worker (Clock in apps/api/src/index.ts),
-- not by one of the portal's. It takes nothing and only deletes what is long over.
grant execute on function app.tidy() to app_user;
