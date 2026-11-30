import fs from "node:fs/promises";
import assert from "node:assert/strict";
import { StudioRuntimes } from "../../apps/server/src/modules/skills/studio-runtime.ts";
import { runScience } from "../../apps/server/src/modules/skills/science.ts";
const runtime = new StudioRuntimes(".nxllm-dev/runtime", ".nxllm-dev/models"),
  csv =
    "x,y\n" +
    Array.from(
      { length: 30 },
      (_, i) => `${i + 1},${3 + 2 * (i + 1) + ((i % 3) - 1) * 0.1}`,
    ).join("\n") +
    "\n1,4.9\n31,\n";
const scripts = {
  python: `import pandas as pd, numpy as np, json
from scipy import stats
from sklearn.model_selection import train_test_split
from sklearn.linear_model import LinearRegression
from sklearn.metrics import mean_squared_error
import matplotlib.pyplot as plt
df=pd.read_csv('/input/data.csv')
duplicates=int(df.duplicated().sum()); missing=int(df.isna().sum().sum())
clean=df.drop_duplicates().dropna()
train,test=train_test_split(clean,test_size=0.25,random_state=17)
model=LinearRegression().fit(train[['x']],train['y'])
pred=model.predict(test[['x']]); mse=float(mean_squared_error(test['y'],pred))
t=stats.ttest_1samp(clean['y']-2*clean['x'],popmean=0)
summary={'input_rows':len(df),'clean_rows':len(clean),'duplicates':duplicates,'missing':missing,'test_rows':len(test),'heldout_mse':mse,'slope':float(model.coef_[0]),'p_value':float(t.pvalue),'forecast_x31':float(model.predict(pd.DataFrame({'x':[31]}))[0])}
print(json.dumps(summary))
assert mse<0.03 and missing==1 and duplicates==1
clean.to_csv('cleaned.csv',index=False)
plt.scatter(clean.x,clean.y); plt.plot(test.x,pred,'rx'); plt.savefig('regression.png');plt.close()
with open('chart.json','w') as f:json.dump({'title':'Observed data','xLabel':'x','yLabel':'y','points':[{'x':float(r.x),'y':float(r.y)} for r in clean.itertuples()]},f)
with open('report.txt','w') as f:json.dump(summary,f)
`,
  r: `d <- read.csv('/input/data.csv')
missing <- sum(is.na(d)); duplicates <- sum(duplicated(d))
clean <- na.omit(unique(d)); fit <- lm(y~x,data=clean)
t <- t.test(clean$y-2*clean$x,mu=0)
forecast <- predict(fit,data.frame(x=31:33),interval='prediction')
clusters <- kmeans(scale(clean),centers=2,nstart=10)
cat('input_rows=',nrow(d),'clean_rows=',nrow(clean),'missing=',missing,'duplicates=',duplicates,'\\n')
print(coef(fit)); print(forecast); cat('p_value=',t$p.value,'clusters=',length(clusters$size),'\\n')
stopifnot(nrow(clean)==30,missing==1,duplicates==1,abs(coef(fit)[['x']]-2)<0.01)
write.csv(clean,'cleaned.csv',row.names=FALSE)
pdf('regression.pdf'); plot(clean$x,clean$y); abline(fit,col='blue'); dev.off()
capture.output(summary(fit),file='report.txt')
`,
};
const evidence = {
  at: new Date().toISOString(),
  scope:
    "Actual pinned Python/R library operations on synthetic numeric data; browser acceptance separately tests AI-generated code.",
  results: [],
};
try {
  for (const [language, code] of Object.entries(scripts)) {
    const result = await runScience(
      runtime,
      { language, code, csv },
      AbortSignal.timeout(90000),
    );
    evidence.results.push({
      language,
      ...result,
      files: result.files.map((f) => ({
        name: f.name,
        bytes: Buffer.from(f.base64, "base64").length,
      })),
    });
    assert.equal(result.ok, true, result.error);
    assert.ok(result.files.length >= 3);
    console.log(language, result.output);
  }
  evidence.passed = true;
} catch (e) {
  evidence.error = String(e.stack ?? e);
  process.exitCode = 1;
} finally {
  await fs.writeFile(
    ".nxllm-dev/studio2-acceptance/data-science-evidence.json",
    JSON.stringify(evidence, null, 2),
  );
}
