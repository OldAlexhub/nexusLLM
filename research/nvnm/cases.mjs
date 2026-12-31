// Freeze a small, non-tool subset. No generated program is evaluated on the host.
import { catalog, libraryHash } from "../../apps/server/src/modules/evaluation/library.ts";
const ids = ["nx-01-01-1","nx-01-04-1","domain-02","domain-06","domain-07",
  "domain-11","domain-14","domain-16","domain-17","domain-12"];
const items = ids.map(id => {
  const {prompt,expected,category} = catalog.find(row => row.id === id);
  return {id,prompt,expected,category};
});
items.push({id:"document",category:"Document",prompt:"Memo: warehouse A closed on Monday. Warehouse B stayed open until Tuesday. Which warehouse closed on Monday? Letter only.",expected:"A"},
 {id:"instruction",category:"Instruction",prompt:"Output just the second word of 'river silver sky'.",expected:"silver"});
console.log(JSON.stringify({libraryHash,items}));
