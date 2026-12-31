options(digits=17)
for(n in c(1,6,20,100,500,1200)) for(k in unique(c(0,1,floor(n/4),floor(n/2),n-1,n))){
 b=binom.test(k,n,p=0.5)
 cat(n,k,b$p.value,b$conf.int[1],b$conf.int[2],"\n")
}
