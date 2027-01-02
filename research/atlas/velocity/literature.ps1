if([Environment]::MachineName -ne 'SERVER-OAH'){throw 'host'}
$records=@()
foreach($id in ('2312.11514 2401.14361 2601.17063 2211.17192 2308.14352 2303.06865 2309.06180 2101.03961 2210.17323 2305.14314 0905.2485 1703.09039 2407.00088 1102.2670 2405.14366' -split ' ')){
 try{
 $url="https://arxiv.org/abs/$id"
 $s=(Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 15 -ErrorAction Stop).Content
 $title=[Net.WebUtility]::HtmlDecode([regex]::Match($s,'(?s)<title>(.*?)</title>').Groups[1].Value)
 if(!$title.Contains($id)){throw 'id'}
 $records+=@{id=$id;title=$title;url=$url;checked=(Get-Date -Format o)}
 $records | ConvertTo-Json | Set-Content -Encoding UTF8 primary.json
 $title
 }catch{Write-Output "$id failed"}
 Start-Sleep -Milliseconds 3300
}



