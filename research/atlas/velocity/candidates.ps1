if([Environment]::MachineName -ne 'SERVER-OAH'){throw 'host'}
$ErrorActionPreference='Stop'
foreach($model in 'Qwen3-235B-A22B-GGUF','Qwen3-Next-80B-A3B-Instruct-GGUF','gpt-oss-120b-GGUF'){
 $c=Get-Content "$model.json" -Raw | ConvertFrom-Json
 $i=0
 foreach($item in $c.files){
  $path="$model-$i.local";$i++
  if(Test-Path $path){continue}
  $url="https://huggingface.co/$($c.repo)/resolve/$($c.revision)/$($item.rfilename)"
  $client=[System.Net.Http.HttpClient]::new()
  try{
   $client.DefaultRequestHeaders.Range=[System.Net.Http.Headers.RangeHeaderValue]::new(0,16777215)
   $resp=$client.GetAsync($url,[System.Net.Http.HttpCompletionOption]::ResponseHeadersRead).GetAwaiter().GetResult()
   if([int]$resp.StatusCode -ne 206 -or $resp.Content.Headers.ContentRange.Length -ne $item.size -or $resp.Content.Headers.ContentRange.To -ne 16777215){throw 'invalid range'}
   $bytes=$resp.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
   if($bytes.Length -ne 16777216){throw 'length'}
   [IO.File]::WriteAllBytes((Join-Path $PWD $path),$bytes)
   $path
  }catch{Write-Output "$path no range"}finally{$client.Dispose()}
 }
}
