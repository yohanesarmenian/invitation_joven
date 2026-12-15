import "reflect-metadata";
import { config } from "dotenv";
import {
  readOperatorSecret,
  recoverPrimaryOwnerPassword,
} from "../src/auth/recover-owner-password.js";

config();

const result = await recoverPrimaryOwnerPassword({
  password: await readOperatorSecret(
    "Temporary password for the primary owner: ",
  ),
});

if (result.recovered) {
  console.log(
    "Primary owner password replaced; sessions ended; change required at next login.",
  );
} else {
  console.error(
    "Recovery refused: no primary owner. Use admin:bootstrap-owner on an empty install.",
  );
  process.exitCode = 1;
}
