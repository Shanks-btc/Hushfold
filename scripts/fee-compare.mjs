import * as S from "@stellar/stellar-sdk";
const nets={
 testnet:{rpc:"https://soroban-testnet.stellar.org",pp:S.Networks.TESTNET,issuer:"GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5"},
 mainnet:{rpc:"https://mainnet.sorobanrpc.com",pp:S.Networks.PUBLIC,issuer:"GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN"}};
const dest=S.StrKey.encodeContract(Buffer.alloc(32,7)); // fresh, never-used contract address
for(const [n,c] of Object.entries(nets)){
  const server=new S.rpc.Server(c.rpc);
  const sac=new S.Asset("USDC",c.issuer).contractId(c.pp);
  const acct=new S.Account(c.issuer,"0");
  const tx=new S.TransactionBuilder(acct,{fee:"100",networkPassphrase:c.pp}).addOperation(
    S.Operation.invokeContractFunction({contract:sac,function:"transfer",args:[
      new S.Address(c.issuer).toScVal(),new S.Address(dest).toScVal(),S.nativeToScVal(1n,{type:"i128"})]})).setTimeout(0).build();
  const sim=await server.simulateTransaction(tx);
  if(sim.error){console.log(n,"ERR",sim.error.slice(0,300));continue;}
  const d=sim.transactionData.build();
  console.log(n,"minResourceFee(stroops)",sim.minResourceFee,"writeBytes",d.resources.writeBytes??d.resources.diskReadBytes, "latest",sim.latestLedger);
  for(const sc of (sim.stateChanges||[])) console.log("  change",sc.type, sc.after? sc.after.toXDR().length+"B":"");
}
