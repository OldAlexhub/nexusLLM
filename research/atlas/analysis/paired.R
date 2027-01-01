# Independent calculation from the paired rows. Uses base R.
args <- commandArgs(trailingOnly=TRUE)
host <- if(length(args)>0) args[1] else 'MOHAMEDGAD'
root <- file.path('research','atlas','tables',host)
p <- read.csv(file.path(root,'paired.csv'))
out <- do.call(rbind,lapply(split(p,p$task),function(x){
  stopifnot(!anyDuplicated(x$rep))
  d <- x$decay-x$lru
  n <- length(d)
  stopifnot(n>=2, max(abs(x$delta-d))<1e-8)
  ci <- qt(.975,n-1)*sd(d)/sqrt(n)
  loo <- sapply(seq_len(n),function(i) mean(d[-i]))
  data.frame(task=x$task[1],n=n,mean=mean(d),median=median(d),sd=sd(d),low=mean(d)-ci,high=mean(d)+ci,relative=mean(100*d/x$lru),d_z=mean(d)/sd(d),looLow=min(loo),looHigh=max(loo),pilotN=ceiling((2.80*sd(d)/0.25)^2))
}))
write.csv(out,file.path(root,'paired-R.csv'),row.names=FALSE)
print(out)
