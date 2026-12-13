# 多重积分

在平面或空间区域上累加；二重积分、三重积分。

## 二重积分

$$
\iint_D f(x,y)\,dA
$$

表示以 $D$ 为底、以 $z=f(x,y)$ 为顶的曲顶柱体体积（带符号）。

## 化为累次积分

若 $D=\{(x,y):a\le x\le b,\ \varphi_1(x)\le y\le\varphi_2(x)\}$，则

$$
\iint_D f\,dA=\int_a^b\left(\int_{\varphi_1(x)}^{\varphi_2(x)}f(x,y)\,dy\right)dx.
$$

## 换元

令 $(x,y)=T(u,v)$，则

$$
\iint_D f(x,y)\,dx\,dy
=\iint_{D'} f(T(u,v))\,\lvert J_T(u,v)\rvert\,du\,dv,
$$

其中 $J_T$ 是雅可比行列式。极坐标是常用特例：$dA=r\,dr\,d\theta$。

多重积分是 [[积分]] 在 [[多元函数]] 上的推广；[[向量场]] 的通量与环量则用曲面积分、线积分表达。
