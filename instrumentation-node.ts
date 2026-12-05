import dns from "node:dns";
import { shouldRunLocally, startLocalScheduler } from "./lib/localScheduler";

if (process.env.DNS_IPV4_FIRST !== "0") dns.setDefaultResultOrder("ipv4first");
if (shouldRunLocally(process.env)) startLocalScheduler();
