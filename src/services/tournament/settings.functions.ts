/**
 * Settings updates are a thin re-export over updateTournament with a narrow
 * patch shape. Keeps the service surface stable when settings gain their own
 * validation, audit-logging or workflow triggers in later phases.
 */
export { updateTournament as updateTournamentSettings } from "./tournaments.functions";
